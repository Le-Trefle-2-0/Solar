import {UsersTable} from "../users-table";
import {DEFAULT_ROLE} from "@/lib/permissions";
import {can, getAccess} from "@/lib/userPermissions";
import {DisplayAccount, type Lateness} from "@/lib/interface";
import prisma from "@/lib/prisma";
import {auth} from "@/lib/auth";
import {headers} from "next/headers";
import {notFound, redirect} from "next/navigation";
import {constructMetadata} from "@/lib/metadata";
import {truncateEmail} from "@/lib/utils";
import {Page} from "@/components/ui";
import {toInvitationInfo} from "@/lib/invitationMail";
import {isUnknownPassword} from "@/lib/invitations";
import {isBotAccount} from "@/lib/accountStanding";
import {VOLUNTEER_PRIVACY_VERSION} from "@/lib/volunteer-privacy";

async function getData(): Promise<{ users: DisplayAccount[], roles: any[] }> {
    const hideEmails = process.env.HIDE_EMAILS_IN_ADMIN === "true";

    const accountsWithLatestTicket = await prisma.user.findMany({
        // Removed accounts are kept, emptied, for the history of écoutes (deleteUserAction)
        where: {NOT: {email: {endsWith: "@compte-supprime.invalid"}}},
        select: {
            id: true,
            name: true,
            username: true,
            email: true,
            role: true,
            documentsStatus: true,
            documentsSentAt: true,
            documentsValidatedAt: true,
            documentsRenewalAt: true,
            documentsText: true,
            firstName: true,
            lastName: true,
            birthDate: true,
            phoneNumber: true,
            addressStreet: true,
            addressNumber: true,
            addressPostalCode: true,
            addressCity: true,
            idCardFileId: true,
            idCardStatus: true,
            idCardRejectReason: true,
            casierFileId: true,
            casierStatus: true,
            casierRejectReason: true,
            lastLoginAt: true,
            lastReminderAt: true,
            onboardedAt: true,
            banned: true,
            createdAt: true,
            volunteerInvitation: true,
            accounts: {select: {providerId: true, updatedAt: true}},
            _count: {select: {sessions: true}},
        },
    });

    // The latest écoute each volunteer took in charge, all time: who no longer comes shows
    const lastTickets = await prisma.ticket.groupBy({
        by: ['assignedUserId'],
        where: {assignedUserId: {not: null}},
        _max: {createdAt: true},
    });
    const lastTicketOf = new Map(lastTickets.map(t => [t.assignedUserId, t._max.createdAt?.getTime() ?? 0]));

    // Lateness on permanences over the last 12 months (#40)
    const since = new Date();
    since.setMonth(since.getMonth() - 12);
    const latenessRows = await prisma.permanenceLateness.findMany({
        where: {recordedAt: {gte: since}},
        orderBy: {recordedAt: 'desc'},
        select: {id: true, userId: true, arrivedAt: true, excusedAt: true, event: {select: {title: true, start: true}}},
    });
    const latenessOf = new Map<string, Lateness[]>();
    for (const l of latenessRows) {
        const list = latenessOf.get(l.userId) ?? [];
        list.push({id: l.id, title: l.event.title, start: l.event.start.getTime(), arrivedAt: l.arrivedAt?.getTime() ?? null, excused: !!l.excusedAt});
        latenessOf.set(l.userId, list);
    }

    // What each one still has to sign: the privacy notice in force and the documents in force
    const [documents, acceptances] = await Promise.all([
        prisma.memberDocument.findMany({where: {active: true}, orderBy: {createdAt: 'asc'}, select: {id: true, title: true, version: true}}),
        prisma.documentAcceptance.findMany({select: {userId: true, documentId: true, privacyVersion: true, acceptedAt: true}}),
    ]);
    const signedBy = new Map<string, {docs: Set<string>; privacy: boolean; last: number}>();
    for (const a of acceptances) {
        const entry = signedBy.get(a.userId) ?? {docs: new Set<string>(), privacy: false, last: 0};
        if (a.documentId) entry.docs.add(a.documentId);
        if (a.privacyVersion === VOLUNTEER_PRIVACY_VERSION) entry.privacy = true;
        entry.last = Math.max(entry.last, a.acceptedAt.getTime());
        signedBy.set(a.userId, entry);
    }
    const pendingOf = (userId: string) => {
        const signed = signedBy.get(userId);
        return [
            ...(signed?.privacy ? [] : ["Notice de confidentialité"]),
            ...documents.filter(d => !signed?.docs.has(d.id)).map(d => (d.version > 1 ? `${d.title} (v${d.version})` : d.title)),
        ];
    };

    // Sign-ins are only dated since lastLoginAt exists: any other trace of use counts as one
    const neverSignedInOf = (acc: typeof accountsWithLatestTicket[number]) =>
        acc.lastLoginAt || acc.onboardedAt || acc._count.sessions || lastTicketOf.has(acc.id) || signedBy.has(acc.id) || isBotAccount(acc.id) || acc.banned
            ? null
            : {hasAccess: acc.accounts.some(a => !isUnknownPassword(a, acc.createdAt)), invitation: acc.volunteerInvitation && toInvitationInfo(acc.volunteerInvitation)};

    // The default role is never offered: no role selected means no access
    const roles = await prisma.role.findMany({
        where: {name: {not: DEFAULT_ROLE}},
        orderBy: {weight: 'desc'}
    });

    return {
        users: accountsWithLatestTicket.map(acc => {
            return {
                id: acc.id,
                name: acc.name,
                username: acc.username as string,
                email: hideEmails ? truncateEmail(acc.email) : acc.email,
                role: acc.role as string,
                lastTicketTimestamp: lastTicketOf.get(acc.id) ?? 0,
                lastLoginAt: acc.lastLoginAt?.getTime() ?? null,
                neverSignedIn: neverSignedInOf(acc),
                lastReminderAt: acc.lastReminderAt?.getTime() ?? null,
                documentsStatus: acc.documentsStatus,
                documentsSentAt: acc.documentsSentAt,
                documentsValidatedAt: acc.documentsValidatedAt,
                documentsRenewalAt: acc.documentsRenewalAt,
                documentsText: acc.documentsText,
                firstName: acc.firstName,
                lastName: acc.lastName,
                birthDate: acc.birthDate,
                phoneNumber: acc.phoneNumber,
                addressStreet: acc.addressStreet,
                addressNumber: acc.addressNumber,
                addressPostalCode: acc.addressPostalCode,
                addressCity: acc.addressCity,
                idCardFileId: acc.idCardFileId,
                idCardStatus: acc.idCardStatus,
                idCardRejectReason: acc.idCardRejectReason,
                casierFileId: acc.casierFileId,
                casierStatus: acc.casierStatus,
                casierRejectReason: acc.casierRejectReason,
                pendingSignatures: pendingOf(acc.id),
                lastSignedAt: signedBy.get(acc.id)?.last || null,
                lateness: latenessOf.get(acc.id) ?? [],
            };
        }),
        roles: roles.map(r => ({id: r.id, name: r.name, icon: r.icon, color: r.color, weight: r.weight}))
    };
}

export const metadata = constructMetadata({
    title: "Administration • Bénévoles",
    noIndex: true,
});

export default async function AdminUsersPage() {
    const session = await auth.api.getSession({
        headers: await headers()
    });

    if (!session) redirect('/auth/sign-in');

    // Permission-based: role names grant nothing by themselves
    const access = await getAccess();
    if (!access || !can(access.permissions, 'management.manage_accounts')) {
        notFound();
    }

    const {users, roles} = await getData()

    return (
        <Page title="Bénévoles" description="Gérez les comptes des bénévoles et leurs accès">
            <UsersTable data={users} availableRoles={roles}/>
        </Page>
    )
}
