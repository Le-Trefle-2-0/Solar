"use server";

import {auth} from "@/lib/auth";
import {accountManagerIds, can, getAccess, getOwnerId, getRank, splitRoles} from "@/lib/userPermissions";
import {headers} from "next/headers";
import {z} from "zod";
import prisma from "@/lib/prisma";
import {randomBytes} from "crypto";
import {getResendClient} from "@/lib/resend";
import {renderEmailTemplate} from "@/lib/email-template";

import {truncateEmail} from "@/lib/utils";
import {broadcast} from "@/lib/broadcast";
import {disconnectFromCalls, endTicketCalls} from "@/lib/voiceRooms";
import {canLinkFile, isFileId} from "@/lib/security/fileAccess";
import {escapeHtml} from "@/lib/security/escape";
import {INVITATION_LINK_DAYS, RESET_LINK_PREFIX} from "@/lib/security/invitationLink";
import {sendInvitationLink} from "@/lib/invitationMail";
import type {InvitationInfo} from "@/lib/invitations";
import {purgeDocuments} from "@/lib/security/documentRetention";
import {listMissing, membershipFields, missingMembershipItems, normalizePhoneNumber} from "@/lib/membership";
import {addYears} from "date-fns";
import {pendingAgreements} from "@/lib/agreements";
import {isBotAccount} from "@/lib/accountStanding";

const inviteSchema = z.object({
    name: z.string().min(1),
    email: z.string().email(),
    // No role = no access: stored as the hidden default role
    roles: z.array(z.string()),
    // Ask for the adhésion documents at first sign-in; off for volunteers already validated elsewhere
    requestMembership: z.boolean().default(true),
});

const DOCUMENT_CHANGED = "Le document a changé depuis son ouverture : rechargez la page pour voir le nouveau fichier.";

/** The volunteer's current file differs from the one the reviewer examined (#254). */
function documentChanged(
    user: {idCardFileId: string | null; casierFileId: string | null},
    type: 'idCard' | 'casier' | 'all',
    examined: {idCard?: string | null; casier?: string | null},
): boolean {
    const kinds = type === 'all' ? ['idCard', 'casier'] as const : [type];
    return kinds.some(kind => (examined[kind] ?? null) !== (kind === 'idCard' ? user.idCardFileId : user.casierFileId));
}

export async function inviteUserAction(formData: z.input<typeof inviteSchema>) {
    const session = await auth.api.getSession({
        headers: await headers(),
    });

    const access = await getAccess();
    const isAuthorized = !!access && can(access.permissions, "management.manage_accounts");

    if (!session || !isAuthorized) {
        return {error: "Unauthorized"};
    }

    const validated = inviteSchema.safeParse(formData);
    if (!validated.success) {
        return {error: "Invalid data"};
    }

    const {name, email, requestMembership} = validated.data;
    const chosen = validated.data.roles.filter((r) => r !== "none");
    const roles = chosen.length ? chosen : ["none"];

    // Same rule as POST /v1/admin/users/:id/role: only existing roles, and below the inviter's own.
    const knownRoles = await prisma.role.findMany({select: {name: true, weight: true, permissions: true}});
    const weights = new Map(knownRoles.map((r) => [r.name, r.weight]));
    // An empty name would be read back as the default role
    if (!roles.every((r) => r.length > 0 && !r.includes(",") && r === r.trim() && weights.has(r))) {
        return {error: "Invalid data"};
    }
    // Handing out roles needs roles.manage, and only roles strictly below the inviter's rank
    // (the owner ranks above every role). Same rule as POST /v1/admin/users/:id/role.
    if (roles.some((r) => r !== "none") && !can(access!.permissions, "roles.manage")) {
        return {error: "Unauthorized"};
    }
    const inviterRank = await getRank(access!.userId, access!.role);
    if (roles.some((r) => weights.get(r)! >= inviterRank)) {
        return {error: "Unauthorized"};
    }
    // A role brings its permissions: only those the inviter holds (same rule as the API)
    if (!access!.isOwner) {
        const permissionsOf = new Map(knownRoles.map((r) => [r.name, parseRolePermissions(r.permissions)]));
        if (roles.some((r) => (permissionsOf.get(r) ?? []).some((p) => !can(access!.permissions, p)))) {
            return {error: "Vous ne pouvez pas attribuer un rôle dont vous n'avez pas toutes les permissions."};
        }
    }

    const primaryRole = roles[0];

    try {
        // 1. Create User and Account via Prisma to ensure reliability
        console.log(`[inviteAction] Creating user ${email}`);

        const userId = randomBytes(16).toString("hex");

        // No password yet: the invitation's link sets the first one (Better Auth's reset creates
        // it), or the account is welcomed with Discord. A random one nobody knew used to be stored
        // here: the account then seemed to have a password, and two-factor authentication asked
        // for it (#225: nothing guessable to sign in with either way)
        const userData = await prisma.user.create({
            data: {
                id: userId,
                email: email.toLowerCase(),
                name,
                emailVerified: false,
                createdAt: new Date(),
                updatedAt: new Date(),
                role: roles.join(","),
                ...membershipFields(requestMembership),
            },
        });

        // 2. Send Welcome Email
        console.log(`[inviteAction] Sending welcome email to ${email}`);
        const resend = getResendClient();
        const {html: welcomeHtml} = renderEmailTemplate({
            title: "Bienvenue sur Le Trèfle 2.0",
            content: `
                <p>Bonjour ${escapeHtml(name)},</p>
                <p>C'est un plaisir de vous accueillir sur la plateforme du Trèfle 2.0 !</p>
                <p>Votre compte a été créé avec succès par un administrateur.</p>
                <p>Dans quelques instants, vous allez recevoir un <strong>deuxième e-mail</strong> contenant un lien sécurisé pour définir votre mot de passe et accéder à votre espace.</p>
                <p><strong>Note importante :</strong> ce lien est valable pendant <strong>${INVITATION_LINK_DAYS} jours</strong>. Passé ce délai, vous pourrez en demander un nouveau avec « Mot de passe oublié » sur la page de connexion.</p>
                <p>À très vite sur Le Trèfle 2.0 !</p>
            `,
        });

        const {data: welcomeData, error: welcomeError} = await resend.emails.send({
            from: "Le Trèfle 2.0 <noreply@solar.letrefle.org>",
            to: email,
            subject: "Le Trèfle 2.0 - Bienvenue parmi nous !",
            html: welcomeHtml,
        });

        if (welcomeError) {
            console.error("[inviteAction] Welcome email error:", welcomeError);
        } else {
            console.log(`[inviteAction] Welcome email sent successfully: ${welcomeData?.id}`);
        }

        // Add a small delay to ensure the welcome email is processed first by the recipient's mail server
        await new Promise(resolve => setTimeout(resolve, 2000));

        // 3. Send the link to choose a first password
        let invitation: InvitationInfo | null = null;
        try {
            invitation = await sendInvitationLink({id: userId, name, email});
        } catch (linkError) {
            // Not thrown: the account exists and the welcome e-mail is sent, the invitation can be
            // sent again (Invitations panel)
            console.error("[inviteAction] Invitation link error:", linkError);
        }

        const hideEmails = process.env.HIDE_EMAILS_IN_ADMIN === "true";
        if (hideEmails) {
            userData.email = truncateEmail(userData.email);
        }

        return {success: true, user: userData, invitation};
    } catch (e: any) {
        console.error("[inviteAction] Error:", e);
        return {error: "L'invitation n'a pas pu être envoyée."};
    }
}

export async function submitDocumentsAction(data: {
    firstName?: string;
    lastName?: string;
    birthDate?: string;
    phoneNumber?: string;
    addressStreet?: string;
    addressNumber?: string;
    addressPostalCode?: string;
    addressCity?: string;
    idCardFileId?: string;
    casierFileId?: string;
}) {
    const session = await auth.api.getSession({
        headers: await headers(),
    });

    if (!session) {
        return {error: "Unauthorized"};
    }

    // Only files this user uploaded may be attached to their profile (#211)
    for (const fileId of [data.idCardFileId, data.casierFileId]) {
        if (fileId === undefined) continue;
        const file = isFileId(fileId)
            ? await prisma.file.findUnique({where: {id: fileId}, select: {uploadedById: true}})
            : null;
        if (!canLinkFile(session.user.id, file)) {
            return {error: "Invalid file"};
        }
    }

    try {
        const updateData: any = {
            documentsSentAt: new Date(),
            documentsStatus: "submitted",
        };

        const text = (value: string | undefined) => value?.trim() || undefined;
        for (const field of ["firstName", "lastName", "addressStreet", "addressNumber", "addressPostalCode", "addressCity"] as const) {
            const value = text(data[field]);
            // 100 characters at most, as in the profile (lib/auth.ts): longer, the register of
            // former volunteers could not hold it
            if (value && value.length > 100) return {error: "Un des champs est trop long (100 caractères au plus)."};
            if (value) updateData[field] = value;
        }
        if (text(data.birthDate)) {
            const birthDate = new Date(data.birthDate!);
            if (isNaN(birthDate.getTime()) || birthDate > new Date()) return {error: "Date de naissance invalide"};
            updateData.birthDate = birthDate;
        }
        if (text(data.phoneNumber)) {
            const phoneNumber = normalizePhoneNumber(data.phoneNumber!);
            if (!phoneNumber) return {error: "Numéro de téléphone invalide"};
            updateData.phoneNumber = phoneNumber;
        }

        if (data.idCardFileId) {
            updateData.idCardFileId = data.idCardFileId;
            updateData.idCardStatus = "submitted";
            updateData.idCardRejectReason = null;
        }
        if (data.casierFileId) {
            updateData.casierFileId = data.casierFileId;
            updateData.casierStatus = "submitted";
            updateData.casierRejectReason = null;
        }

        const previous = await prisma.user.findUnique({
            where: {id: session.user.id},
            select: {
                idCardFileId: true, casierFileId: true, idCardStatus: true, casierStatus: true,
                firstName: true, lastName: true, birthDate: true, phoneNumber: true,
                addressNumber: true, addressStreet: true, addressPostalCode: true, addressCity: true,
            },
        });
        if (!previous) return {error: "Unauthorized"};
        // A file is marked as sent only once complete: the profile as it will be, and its documents
        const missing = missingMembershipItems(
            {...previous, ...updateData},
            {idCard: !!data.idCardFileId, casier: !!data.casierFileId},
        );
        if (missing.length) return {error: `Dossier incomplet : il manque ${listMissing(missing)}.`};

        await prisma.user.update({
            where: {id: session.user.id},
            data: updateData,
        });
        // Replaced documents and abandoned uploads are deleted (#272)
        await purgeDocuments([session.user.id], [previous?.idCardFileId, previous?.casierFileId])
            .catch(e => console.error("[submitDocumentsAction] document purge failed:", e));

        await notifyDocumentsUpdate(session.user.id, 'submitted');

        return {success: true};
    } catch (e: any) {
        console.error("[submitDocumentsAction] Error:", e);
        return {error: "Les documents n'ont pas pu être envoyés."};
    }
}

/**
 * Approves documents. `examinedFileIds` are the files the reviewer had on screen: if the volunteer
 * sent another file meanwhile, nothing is approved (#254).
 */
export async function validateDocumentsAction(
    userId: string,
    type: 'idCard' | 'casier' | 'all' = 'all',
    examinedFileIds: {idCard?: string | null; casier?: string | null} = {},
) {
    const session = await auth.api.getSession({
        headers: await headers(),
    });

    const access = await getAccess();
    const isAuthorized = !!access && can(access.permissions, "management.manage_accounts");

    if (!session || !isAuthorized) {
        return {error: "Unauthorized"};
    }

    try {
        const updateData: any = {};
        if (type === 'idCard' || type === 'all') {
            updateData.idCardStatus = "validated";
            updateData.idCardRejectReason = null;
        }
        if (type === 'casier' || type === 'all') {
            updateData.casierStatus = "validated";
            updateData.casierRejectReason = null;
        }

        // If both are validated, mark global status as validated
        const user = await prisma.user.findUnique({where: {id: userId}});
        if (!user) return {error: "User not found"};
        if (documentChanged(user, type, examinedFileIds)) return {error: DOCUMENT_CHANGED};

        const newIdCardStatus = updateData.idCardStatus || user.idCardStatus;
        const newCasierStatus = updateData.casierStatus || user.casierStatus;

        if (newIdCardStatus === 'validated' && newCasierStatus === 'validated') {
            updateData.documentsStatus = "validated";
            updateData.documentsValidatedAt = new Date();
        }

        await prisma.user.update({
            where: {id: userId},
            data: updateData,
        });

        await notifyDocumentsUpdate(userId, updateData.documentsStatus || 'partial');

        // complete: every document now validated, the review is over
        return {success: true, complete: updateData.documentsStatus === "validated"};
    } catch (e: any) {
        console.error("[validateDocumentsAction] Error:", e);
        return {error: "Les documents n'ont pas pu être validés."};
    }
}

export async function rejectDocumentAction(userId: string, type: 'idCard' | 'casier', reason: string, examinedFileId?: string | null) {
    const session = await auth.api.getSession({
        headers: await headers(),
    });

    const access = await getAccess();
    const isAuthorized = !!access && can(access.permissions, "management.manage_accounts");

    if (!session || !isAuthorized) {
        return {error: "Unauthorized"};
    }

    try {
        const user = await prisma.user.findUnique({where: {id: userId}, select: {idCardFileId: true, casierFileId: true}});
        if (!user) return {error: "User not found"};
        if (documentChanged(user, type, {[type]: examinedFileId})) return {error: DOCUMENT_CHANGED};
        const updateData: any = {
            documentsStatus: "rejected"
        };
        if (type === 'idCard') {
            updateData.idCardStatus = "rejected";
            updateData.idCardRejectReason = reason;
        } else {
            updateData.casierStatus = "rejected";
            updateData.casierRejectReason = reason;
        }

        await prisma.user.update({
            where: {id: userId},
            data: updateData,
        });

        await notifyDocumentsUpdate(userId, 'rejected');
        // Refused documents cut access: open connections are checked again (#247)
        await broadcast(null, 'permissionsUpdate', {userId});

        return {success: true};
    } catch (e: any) {
        console.error("[rejectDocumentAction] Error:", e);
        return {error: "Le document n'a pas pu être refusé."};
    }
}

export async function requestRenewalAction(userId: string) {
    const session = await auth.api.getSession({
        headers: await headers(),
    });

    const access = await getAccess();
    const isAuthorized = !!access && can(access.permissions, "management.manage_accounts");

    if (!session || !isAuthorized) {
        return {error: "Unauthorized"};
    }
    if (typeof userId !== "string" || !userId) return {error: "Invalid data"};

    // Erases the member's documents: never the owner's, nor those of a member of equal or higher
    // rank (as deleting an account), except one's own
    const target = await prisma.user.findUnique({where: {id: userId}, select: {id: true, role: true}});
    if (!target) return {error: "Utilisateur introuvable."};
    if (userId !== access!.userId) {
        if (target.id === await getOwnerId()) return {error: "Les documents du propriétaire de l'application ne peuvent pas être réinitialisés."};
        if (await getRank(target.id, target.role) >= await getRank(access!.userId, access!.role)) {
            return {error: "Vous ne pouvez pas réinitialiser les documents d'un membre de rang égal ou supérieur."};
        }
    }

    try {
        const previous = await prisma.user.findUnique({where: {id: userId}, select: {idCardFileId: true, casierFileId: true}});
        await prisma.user.update({
            where: {id: userId},
            data: {
                documentsRenewalAt: new Date(),
                documentsStatus: "missing", // Reset status to missing to trigger renewal UI
                idCardStatus: "missing",
                idCardFileId: null,
                idCardRejectReason: null,
                casierStatus: "missing",
                casierFileId: null,
                casierRejectReason: null,
            },
        });

        // The previous documents are no longer kept (#272)
        await purgeDocuments([userId], [previous?.idCardFileId, previous?.casierFileId])
            .catch(e => console.error("[requestRenewalAction] document purge failed:", e));

        await notifyDocumentsUpdate(userId, 'missing');

        return {success: true};
    } catch (e: any) {
        console.error("[requestRenewalAction] Error:", e);
        return {error: "Le renouvellement n'a pas pu être demandé."};
    }
}

export async function requestAllRenewalAction() {
    const session = await auth.api.getSession({
        headers: await headers(),
    });

    const access = await getAccess();
    const isAuthorized = !!access && can(access.permissions, "management.manage_accounts");

    if (!session || !isAuthorized) {
        return {error: "Unauthorized"};
    }

    try {
        // Everyone except the owner and holders of a role with admin.sudo
        // (decided by permission, not by a role being called "admin")
        const [users, roleRows, ownerId] = await Promise.all([
            prisma.user.findMany({select: {id: true, role: true}}),
            prisma.role.findMany({select: {name: true, permissions: true}}),
            getOwnerId(),
        ]);
        const sudoRoles = new Set(roleRows.filter((r) => {
            try {
                return (JSON.parse(r.permissions || "[]") as unknown[]).includes("admin.sudo");
            } catch {
                return false;
            }
        }).map((r) => r.name));
        const targets = users
            .filter((u) => u.id !== ownerId && !splitRoles(u.role).some((r) => sudoRoles.has(r)))
            .map((u) => u.id);

        const previous = await prisma.user.findMany({where: {id: {in: targets}}, select: {idCardFileId: true, casierFileId: true}});
        await prisma.user.updateMany({
            where: {id: {in: targets}},
            data: {
                documentsRenewalAt: new Date(),
                documentsStatus: "missing",
                idCardStatus: "missing",
                idCardFileId: null,
                idCardRejectReason: null,
                casierStatus: "missing",
                casierFileId: null,
                casierRejectReason: null,
            },
        });
        // The previous documents are no longer kept (#272)
        await purgeDocuments(targets, previous.flatMap(u => [u.idCardFileId, u.casierFileId]))
            .catch(e => console.error("[requestAllRenewalAction] document purge failed:", e));
        return {success: true};
    } catch (e: any) {
        console.error("[requestAllRenewalAction] Error:", e);
        return {error: "Le renouvellement n'a pas pu être demandé."};
    }
}

/** E-mail domain of removed accounts (never deliverable): such accounts are hidden from lists. */
const DELETED_EMAIL_DOMAIN = "@compte-supprime.invalid";

/**
 * Removes an account (#248). Requires management.manage_accounts; the owner, yourself and anyone
 * at or above your rank cannot be removed (Better Auth's own admin endpoints are disabled).
 *
 * The account is closed and emptied rather than deleted: its messages in écoutes and its planning
 * history must stay attributed to a volunteer (a message without an author is shown as the
 * visitor's). In one transaction: personal data, documents and roles are cleared, the account is
 * banned, sessions, passwords, passkeys, second factors and API keys are deleted, upcoming
 * registrations are removed and écoutes in progress go back to the queue. Then every open
 * connection of the account is closed.
 */
export async function deleteUserAction(userId: string) {
    const access = await getAccess();
    if (!access || !can(access.permissions, "management.manage_accounts")) return {error: "Unauthorized"};
    if (typeof userId !== "string" || !userId) return {error: "Invalid data"};
    if (userId === access.userId) return {error: "Vous ne pouvez pas supprimer votre propre compte."};

    const target = await prisma.user.findUnique({where: {id: userId}, select: {id: true, role: true}});
    if (!target) return {error: "Utilisateur introuvable."};
    if (target.id === await getOwnerId()) return {error: "Le propriétaire de l'application ne peut pas être supprimé."};
    if (await getRank(target.id, target.role) >= await getRank(access.userId, access.role)) {
        return {error: "Vous ne pouvez pas supprimer un membre de rang égal ou supérieur."};
    }

    return closeAccount(userId, access.userId);
}

/** What the member types to confirm, on the website and in the app */
const DELETE_OWN_ACCOUNT_WORD = "SUPPRIMER";

/**
 * A member closes their own account (Paramètres › Sécurité on the website, Paramètres in the app:
 * App Store guideline 5.1.1(v)), as a manager would (closeAccount): personal data, documents,
 * sessions and phones go at once; the register of former volunteers keeps who they were for
 * 5 years. Asked with the session alone, so that a member whose access is held back (documents,
 * second factor) can still leave. Not for the owner of the application nor the bot account.
 */
async function deleteOwnAccount(userId: string, confirmation: unknown) {
    if (typeof confirmation !== "string" || confirmation.trim().toUpperCase() !== DELETE_OWN_ACCOUNT_WORD) {
        return {error: `Tapez ${DELETE_OWN_ACCOUNT_WORD} pour confirmer.`};
    }
    if (userId === await getOwnerId()) {
        return {error: "Le compte du propriétaire de l'application ne peut pas être supprimé ainsi : transférez d'abord la propriété."};
    }
    if (isBotAccount(userId)) return {error: "Le compte du bot ne peut pas être supprimé ainsi."};
    const user = await prisma.user.findUnique({where: {id: userId}, select: {banned: true, email: true}});
    if (!user || user.email.endsWith(DELETED_EMAIL_DOMAIN)) return {error: "Compte introuvable."};
    return closeAccount(userId, userId);
}

/** Exported, so reachable from any page: it acts only on the account of the session that calls it */
export async function deleteOwnAccountAction(confirmation: string) {
    const session = await auth.api.getSession({headers: await headers()});
    if (!session) return {error: "Unauthorized"};
    return deleteOwnAccount(session.user.id, confirmation);
}

/** At most this many accounts per bulk action: a slip of the "select all" stays bounded. */
const BULK_LIMIT = 200;

const idsSchema = z.array(z.string().min(1).max(64)).min(1).max(BULK_LIMIT);

/**
 * "Nous ne vous avons pas vu depuis un moment": an e-mail to volunteers who no longer come, from
 * the Bénévoles page (several at once). It asks them to sign in if they want to stay, or to say
 * so if they would rather leave, and says their access may be closed otherwise, so that no
 * forgotten account keeps a way into the écoutes. The date is kept to show who was reminded.
 */
export async function sendInactivityReminderAction(userIds: string[]) {
    const access = await getAccess();
    if (!access || !can(access.permissions, "management.manage_accounts")) return {error: "Unauthorized"};
    const parsed = idsSchema.safeParse(userIds);
    if (!parsed.success) return {error: "Invalid data"};

    const users = await prisma.user.findMany({
        // banned is NULL on most accounts: "not true" in SQL would leave them out too
        where: {id: {in: parsed.data}, OR: [{banned: false}, {banned: null}], NOT: {email: {endsWith: DELETED_EMAIL_DOMAIN}}},
        select: {id: true, name: true, email: true},
    });
    const resend = getResendClient();
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const sent: string[] = [];
    for (const user of users) {
        const {html} = renderEmailTemplate({
            title: "Vous nous manquez",
            content: `
                <p>Bonjour ${escapeHtml(user.name)},</p>
                <p>Cela fait un moment que nous ne vous avons pas vu sur Solar, l'espace des bénévoles du Trèfle 2.0.</p>
                <p>Si vous souhaitez continuer l'aventure, il vous suffit de vous connecter : <a href="${appUrl}/auth/sign-in">${appUrl.replace(/^https?:\/\//, "")}</a>. Vous y retrouverez le planning et les permanences à venir.</p>
                <p>Si vous préférez vous arrêter, ce n'est pas un problème : répondez simplement à la personne qui coordonne votre équipe. Sans nouvelles de votre part, votre accès pourra être fermé pour protéger les écoutes et les données qu'elles contiennent.</p>
                <p>Merci pour tout ce que vous avez donné,<br/>L'équipe du Trèfle 2.0</p>
            `,
        });
        const {error} = await resend.emails.send({
            from: "Le Trèfle 2.0 <noreply@solar.letrefle.org>",
            to: user.email,
            subject: "Le Trèfle 2.0 - Vous nous manquez",
            html,
        });
        if (error) {
            console.error("[reminder] not sent:", error);
            continue;
        }
        sent.push(user.id);
    }
    const now = new Date();
    if (sent.length) await prisma.user.updateMany({where: {id: {in: sent}}, data: {lastReminderAt: now}});
    return {
        success: true, sent: sent.length, failed: users.length - sent.length,
        // Banned or deleted in the meantime: not reminded
        skipped: parsed.data.length - users.length,
        at: now.getTime(), ids: sent,
    };
}

/** Each waits for its e-mail to go: a request stays short */
const RESEND_LIMIT = 50;
/** Resend refuses e-mails sent too fast */
const RESEND_PAUSE_MS = 500;

/**
 * Sends the invitation again, with a new link, to those who have never signed in (Invitations
 * panel). Anyone who has is left out: they have « Mot de passe oublié ».
 */
export async function resendInvitationsAction(userIds: string[]) {
    const access = await getAccess();
    if (!access || !can(access.permissions, "management.manage_accounts")) return {error: "Unauthorized"};
    const parsed = idsSchema.max(RESEND_LIMIT).safeParse(userIds);
    if (!parsed.success) return {error: "Invalid data"};

    const users = await prisma.user.findMany({
        where: {
            id: {in: parsed.data}, lastLoginAt: null, onboardedAt: null, sessions: {none: {}},
            OR: [{banned: false}, {banned: null}], NOT: {email: {endsWith: DELETED_EMAIL_DOMAIN}},
        },
        select: {id: true, name: true, email: true},
    });
    const results: {id: string; invitation: InvitationInfo}[] = [];
    for (const [i, user] of users.filter(u => !isBotAccount(u.id)).entries()) {
        if (i) await new Promise(resolve => setTimeout(resolve, RESEND_PAUSE_MS));
        try {
            results.push({id: user.id, invitation: await sendInvitationLink(user, true)});
        } catch (e) {
            console.error("[resendInvitations] link not created:", e);
        }
    }
    return {success: true, results};
}

/**
 * What a member still has to do for their administrative file, as sentences for an e-mail: the
 * information and documents to send (with the reason of a refusal), and what is left to sign. Empty
 * when nothing is up to them (complete, or sent and waiting for an administrator's check).
 */
async function fileToDo(user: {
    id: string; documentsStatus: string | null; idCardRejectReason: string | null; casierRejectReason: string | null;
} & Parameters<typeof missingMembershipItems>[0]): Promise<string[]> {
    const todo: string[] = [];
    if (user.documentsStatus !== "validated" && user.documentsStatus !== "submitted") {
        const missing = missingMembershipItems(user);
        if (missing.length) todo.push(`Compléter votre dossier d'adhésion : ${listMissing(missing)}.`);
        if (user.idCardRejectReason) todo.push(`Renvoyer votre pièce d'identité (refusée : ${user.idCardRejectReason}).`);
        if (user.casierRejectReason) todo.push(`Renvoyer votre extrait de casier judiciaire (refusé : ${user.casierRejectReason}).`);
        if (!todo.length) todo.push("Envoyer votre dossier d'adhésion.");
    }
    const agreements = await pendingAgreements(user.id);
    const toSign = [
        ...(agreements.privacyVersion ? ["la notice de confidentialité des bénévoles"] : []),
        ...agreements.documents.map(d => (d.version > 1 ? `${d.title} (version ${d.version})` : d.title)),
    ];
    if (toSign.length) todo.push(`Signer ${toSign.length > 1 ? "les documents suivants" : "ce document"} : ${toSign.join(", ")}.`);
    return todo;
}

/**
 * "Votre dossier de bénévole n'est pas complet": an e-mail to the volunteers chosen on the
 * Bénévoles page (usually after « Dossier incomplet »), telling each what is still to do and where
 * (signing in to Solar opens the file and the documents to sign). Those with nothing to do on their
 * side are not written to; the date is kept, as for the other reminder.
 */
export async function sendFileReminderAction(userIds: string[]) {
    const access = await getAccess();
    if (!access || !can(access.permissions, "management.manage_accounts")) return {error: "Unauthorized"};
    const parsed = idsSchema.safeParse(userIds);
    if (!parsed.success) return {error: "Invalid data"};

    const users = await prisma.user.findMany({
        where: {id: {in: parsed.data}, OR: [{banned: false}, {banned: null}], NOT: {email: {endsWith: DELETED_EMAIL_DOMAIN}}},
        select: {
            id: true, name: true, email: true, documentsStatus: true,
            firstName: true, lastName: true, birthDate: true, phoneNumber: true,
            addressNumber: true, addressStreet: true, addressPostalCode: true, addressCity: true,
            idCardStatus: true, idCardFileId: true, idCardRejectReason: true,
            casierStatus: true, casierFileId: true, casierRejectReason: true,
        },
    });
    const resend = getResendClient();
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const sent: string[] = [];
    let nothingToDo = 0;
    let failed = 0;
    for (const user of users) {
        const todo = await fileToDo(user);
        if (!todo.length) {
            nothingToDo++;
            continue;
        }
        const {html} = renderEmailTemplate({
            title: "Votre dossier de bénévole",
            content: `
                <p>Bonjour ${escapeHtml(user.name)},</p>
                <p>Votre dossier de bénévole au Trèfle 2.0 n'est pas encore complet. Il vous reste à :</p>
                <ul>${todo.map(t => `<li>${escapeHtml(t)}</li>`).join("")}</ul>
                <p>Connectez-vous à Solar, l'espace des bénévoles : tout s'ouvre dès la connexion. <a href="${appUrl}/app">${appUrl.replace(/^https?:\/\//, "")}</a></p>
                <p>Ces éléments sont nécessaires pour vous accompagner sur les écoutes. Une question, une difficulté ? Répondez à la personne qui coordonne votre équipe.</p>
                <p>Merci,<br/>L'équipe du Trèfle 2.0</p>
            `,
        });
        const {error} = await resend.emails.send({
            from: "Le Trèfle 2.0 <noreply@solar.letrefle.org>",
            to: user.email,
            subject: "Le Trèfle 2.0 - Votre dossier de bénévole à compléter",
            html,
        });
        if (error) {
            console.error("[file reminder] not sent:", error);
            failed++;
            continue;
        }
        sent.push(user.id);
    }
    const now = new Date();
    if (sent.length) await prisma.user.updateMany({where: {id: {in: sent}}, data: {lastReminderAt: now}});
    return {
        success: true, sent: sent.length, failed, nothingToDo,
        skipped: parsed.data.length - users.length,
        at: now.getTime(), ids: sent,
    };
}

/**
 * Excuses a lateness on a permanence (#40), or takes the excuse back: forgot to join while there,
 * warned beforehand. An excused one stays listed, and is no longer counted.
 */
export async function excuseLatenessAction(id: string, excused: boolean) {
    const access = await getAccess();
    if (!access || !can(access.permissions, "management.manage_accounts")) return {error: "Unauthorized"};
    if (typeof id !== "string" || !id || id.length > 64 || typeof excused !== "boolean") return {error: "Invalid data"};
    const {count} = await prisma.permanenceLateness.updateMany({
        where: {id},
        data: excused ? {excusedAt: new Date(), excusedById: access.userId} : {excusedAt: null, excusedById: null},
    });
    return count ? {success: true} : {error: "Retard introuvable."};
}

/** Closes several accounts, one by one with the same checks as deleteUserAction (rank, owner, oneself). */
export async function deleteUsersAction(userIds: string[]) {
    const access = await getAccess();
    if (!access || !can(access.permissions, "management.manage_accounts")) return {error: "Unauthorized"};
    const parsed = idsSchema.safeParse(userIds);
    if (!parsed.success) return {error: "Invalid data"};
    const deleted: string[] = [];
    const refused: {id: string; error: string}[] = [];
    for (const id of parsed.data) {
        const result = await deleteUserAction(id);
        if ("success" in result && result.success) deleted.push(id);
        else refused.push({id, error: result.error ?? "La suppression a échoué."});
    }
    return {success: true, deleted, refused};
}

/** Of these addresses, those that already have an account (for the bulk invitation's preview). */
export async function existingEmailsAction(emails: string[]) {
    const access = await getAccess();
    if (!access || !can(access.permissions, "management.manage_accounts")) return {error: "Unauthorized"};
    const parsed = z.array(z.string().max(320)).max(2000).safeParse(emails);
    if (!parsed.success) return {error: "Invalid data"};
    const found = await prisma.user.findMany({
        where: {email: {in: parsed.data.map(e => e.toLowerCase())}},
        select: {email: true},
    });
    return {success: true, emails: found.map(u => u.email.toLowerCase())};
}

function parseRolePermissions(json: string | null): string[] {
    try {
        const parsed = JSON.parse(json || "[]");
        return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === "string") : [];
    } catch {
        return [];
    }
}

const clip = (value: string | null) => value === null ? null : value.slice(0, 191);

/**
 * Where a member's documents stand: to the account managers (their list of documents to review)
 * and to the member themself, never to every connected member.
 */
async function notifyDocumentsUpdate(userId: string, status: string) {
    const recipients = new Set([userId, ...await accountManagerIds().catch(() => [] as string[])]);
    await Promise.all([...recipients].map(id => broadcast(null, "documentsUpdate", {userId, status}, {userId: id})));
}

/** How long the register keeps a former volunteer, and their signatures, after they leave. */
const MEMBERSHIP_RECORD_YEARS = 5;

/**
 * Closes and empties an account, after filing it in the register of former volunteers. Only an
 * account manager does it (the callers check who may): volunteers cannot delete their own account.
 */
async function closeAccount(userId: string, managerId: string) {
    try {
        const now = new Date();
        // Its écoutes in a call: the call ends once the account is closed (it would stay in it)
        const calls = await prisma.ticket.findMany({
            where: {assignedUserId: userId, voice: true, statusName: {in: ["waiting", "started"]}, channelId: {not: null}},
            select: {channelId: true},
        });
        await prisma.$transaction(async (tx) => {
            // The register of former volunteers keeps who they were, and when they joined and left:
            // their registration and signatures stay provable for 5 years (MembershipRecord)
            const person = await tx.user.findUniqueOrThrow({
                where: {id: userId},
                select: {name: true, email: true, firstName: true, lastName: true, createdAt: true},
            });
            await tx.membershipRecord.upsert({
                where: {userId},
                // The register's columns hold 191 characters: a longer name never blocks the closing
                create: {
                    userId, name: clip(person.name)!, email: clip(person.email)!, firstName: clip(person.firstName), lastName: clip(person.lastName),
                    joinedAt: person.createdAt, leftAt: now, closedById: managerId,
                    purgeAfter: addYears(now, MEMBERSHIP_RECORD_YEARS),
                },
                update: {},
            });
            await tx.user.update({
                where: {id: userId},
                data: {
                    name: "Compte supprimé",
                    email: `supprime-${userId}${DELETED_EMAIL_DOMAIN}`,
                    emailVerified: false,
                    image: null,
                    username: null,
                    displayUsername: null,
                    role: "none",
                    banned: true,
                    banReason: "Compte supprimé",
                    banExpires: null,
                    twoFactorEnabled: false,
                    firstName: null,
                    lastName: null,
                    birthDate: null,
                    phoneNumber: null,
                    addressStreet: null,
                    addressNumber: null,
                    addressPostalCode: null,
                    addressCity: null,
                    documentsText: null,
                    idCardFileId: null,
                    idCardRejectReason: null,
                    casierFileId: null,
                    casierRejectReason: null,
                    updatedAt: now,
                },
            });
            await tx.session.deleteMany({where: {userId}});
            await tx.account.deleteMany({where: {userId}});
            // An invitation still pending must not give the closed account a password
            await tx.verification.deleteMany({where: {value: userId, identifier: {startsWith: RESET_LINK_PREFIX}}});
            await tx.volunteerInvitation.deleteMany({where: {userId}});
            await tx.passkey.deleteMany({where: {userId}});
            await tx.twoFactor.deleteMany({where: {userId}});
            await tx.apikey.deleteMany({where: {userId}});
            await tx.member.deleteMany({where: {userId}});
            await tx.eventRegistration.deleteMany({where: {userId, event: {start: {gt: now}}}});
            // Nothing more is posted or pushed in its name: its scheduled messages and its phones go
            await tx.scheduledMessage.deleteMany({where: {userId}});
            await tx.pushDevice.deleteMany({where: {userId}});
            // Écoutes in progress go back to those waiting for a volunteer
            await tx.ticket.updateMany({
                where: {assignedUserId: userId, statusName: {in: ["waiting", "started"]}},
                data: {assignedUserId: null, statusName: "waiting", statusLabel: "Non-Assignée"},
            });
        });

        // A removed account keeps no identity document (#272)
        // ...but the documents volunteers sign stay, whoever uploaded them
        const memberFiles = (await prisma.memberDocument.findMany({select: {fileId: true}})).map(d => d.fileId);
        await prisma.file.deleteMany({where: {uploadedById: userId, id: {notIn: memberFiles}}})
            .catch(e => console.error("[removeUser] document purge failed:", e));

        // Check the result instead of assuming it (#248)
        const after = await prisma.user.findUnique({
            where: {id: userId},
            select: {banned: true, _count: {select: {sessions: true, accounts: true, apikeys: true, passkeys: true}}},
        });
        if (!after?.banned || Object.values(after._count).some(n => n > 0)) {
            return {error: "La suppression n'a pas pu être vérifiée. Réessayez."};
        }

        await endTicketCalls(calls.map(t => t.channelId!)).catch(e => console.error("[removeUser] calls not ended:", e));
        await disconnectFromCalls(userId);

        // Close the account's open WebSocket connections and refresh everyone's rights
        await broadcast(null, "permissionsUpdate", {userId});
        return {success: true};
    } catch (e) {
        console.error("[closeAccount] Error:", e);
        return {error: "La suppression a échoué."};
    }
}

/** The register of former volunteers, with their signatures (account managers only). */
export async function membershipRegisterAction() {
    const access = await getAccess();
    if (!access || !can(access.permissions, "management.manage_accounts")) return {error: "Unauthorized"};
    const records = await prisma.membershipRecord.findMany({orderBy: {leftAt: "desc"}, take: 500});
    const signatures = await prisma.documentAcceptance.findMany({
        where: {userId: {in: records.map(r => r.userId)}},
        orderBy: {acceptedAt: "asc"},
        select: {userId: true, acceptedAt: true, signatureName: true, privacyVersion: true, ip: true, document: {select: {title: true, version: true}}},
    });
    const hideEmails = process.env.HIDE_EMAILS_IN_ADMIN === "true";
    return {
        success: true,
        records: records.map(r => ({
            id: r.id,
            name: [r.firstName, r.lastName].filter(Boolean).join(" ") || r.name,
            email: hideEmails ? truncateEmail(r.email) : r.email,
            joinedAt: r.joinedAt.getTime(),
            leftAt: r.leftAt.getTime(),
            purgeAfter: r.purgeAfter.getTime(),
            signatures: signatures.filter(s => s.userId === r.userId).map(s => ({
                what: s.document ? `${s.document.title} (version ${s.document.version})` : `Notice de confidentialité des bénévoles (${s.privacyVersion})`,
                at: s.acceptedAt.getTime(),
                signatureName: s.signatureName,
                ip: s.ip,
            })),
        })),
    };
}
