"use server";

import {z} from "zod";
import {revalidatePath} from "next/cache";
import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {applicantName, HANDLERS, handlersOf, handlesApplications, MAX_MESSAGE_LENGTH, stageOf, stagesOf} from "@/lib/recruitments";
import {mailApplicant, messageHtml} from "@/lib/recruitmentMail";
import {escapeHtml} from "@/lib/security/escape";

/*
 * Handling an application (Administration › Recrutement › Candidatures): moving it to another
 * step, the recruiters' notes, erasing it. Every action checks that the member handles that
 * recruitment's applications: recruitments.manage, or a responsable of its pôle with recruitments.review.
 */

const ID = z.string().min(1).max(64);
const MAX_NOTE_LENGTH = 5000;

type Result = {success: true} | {error: string};

/** The application, when this member may handle it. */
async function handled(applicationId: string) {
    const access = await getAccess();
    if (!access) return null;
    const application = await prisma.recruitmentApplication.findUnique({
        where: {id: applicationId},
        select: {
            id: true, stage: true, recruitmentId: true,
            recruitment: {select: {stages: true, ...HANDLERS}},
        },
    });
    if (!application) return null;
    if (!handlesApplications(access.permissions, access.userId, handlersOf(application.recruitment))) return null;
    return {access, application};
}

const refresh = (id: string) => {
    revalidatePath("/app/recruitments/candidatures");
    revalidatePath(`/app/recruitments/candidatures/${id}`);
};

/** Moves an application to another of its recruitment's steps; the history keeps who and when. */
export async function moveApplication(applicationId: string, stageId: string): Promise<Result> {
    const id = ID.parse(applicationId);
    const found = await handled(id);
    if (!found) return {error: "Cette candidature n'existe plus, ou vous n'y avez pas accès."};
    const {access, application} = found;
    const stage = stagesOf(application.recruitment.stages).find(s => s.id === stageId);
    if (!stage) return {error: "Cette étape n'existe plus dans le recrutement."};
    if (stage.id === application.stage) return {success: true};
    await prisma.$transaction([
        prisma.recruitmentApplication.update({where: {id}, data: {stage: stage.id}}),
        prisma.recruitmentApplicationEvent.create({
            data: {applicationId: id, kind: "stage", authorId: access.userId, fromStage: application.stage, toStage: stage.id},
        }),
    ]);
    refresh(id);
    return {success: true};
}

/**
 * Writes to the person: kept in the application's history, shown on their private link, and
 * e-mailed to them with that link (from where they answer). Not for a withdrawn application.
 */
export async function sendApplicationMessage(applicationId: string, content: string): Promise<Result> {
    const id = ID.parse(applicationId);
    const text = typeof content === "string" ? content.trim() : "";
    if (!text) return {error: "Le message est vide."};
    if (text.length > MAX_MESSAGE_LENGTH) return {error: "Un message fait 5 000 caractères au plus."};
    const found = await handled(id);
    if (!found) return {error: "Cette candidature n'existe plus, ou vous n'y avez pas accès."};
    const application = await prisma.recruitmentApplication.findUniqueOrThrow({
        where: {id},
        select: {email: true, firstName: true, withdrawnAt: true, recruitment: {select: {title: true, contactEmail: true}}},
    });
    if (application.withdrawnAt) return {error: "La personne a retiré sa candidature : elle ne reçoit plus de message."};
    if (!application.email) return {error: "Pas d'adresse e-mail dans cette candidature : impossible de lui écrire."};

    await prisma.$transaction([
        prisma.recruitmentApplicationEvent.create({data: {applicationId: id, kind: "message_out", authorId: found.access.userId, content: text}}),
        prisma.recruitmentApplication.update({where: {id}, data: {lastContactAt: new Date()}}),
    ]);
    const sent = await mailApplicant(application.email, id, `${application.recruitment.title} : un message de l'équipe de recrutement`,
        "Un message de l'équipe de recrutement",
        `<p style="color: #666; font-size: 13px;">Au sujet de votre candidature « ${escapeHtml(application.recruitment.title)} » :</p>${messageHtml(text)}`,
        {replyTo: application.recruitment.contactEmail});
    refresh(id);
    // Kept even when the e-mail failed: it is on their private link
    return sent ? {success: true} : {error: "Message enregistré, mais l'e-mail n'a pas pu partir : il reste visible sur le lien privé de la personne."};
}

/** A note for the other recruiters, never shown to the person. */
export async function addApplicationNote(applicationId: string, content: string): Promise<Result> {
    const id = ID.parse(applicationId);
    const text = typeof content === "string" ? content.trim() : "";
    if (!text) return {error: "La note est vide."};
    if (text.length > MAX_NOTE_LENGTH) return {error: "Une note fait 5 000 caractères au plus."};
    const found = await handled(id);
    if (!found) return {error: "Cette candidature n'existe plus, ou vous n'y avez pas accès."};
    await prisma.recruitmentApplicationEvent.create({
        data: {applicationId: id, kind: "note", authorId: found.access.userId, content: text},
    });
    refresh(id);
    return {success: true};
}

/** Removes one's own note. */
export async function deleteApplicationNote(noteId: string): Promise<Result> {
    const id = ID.parse(noteId);
    const access = await getAccess();
    if (!access) return {error: "Non autorisé"};
    const note = await prisma.recruitmentApplicationEvent.findUnique({where: {id}, select: {kind: true, authorId: true, applicationId: true}});
    if (!note || note.kind !== "note" || note.authorId !== access.userId) return {error: "Vous ne pouvez retirer que vos propres notes."};
    // Still a recruiter of it
    if (!await handled(note.applicationId)) return {error: "Vous n'avez plus accès à cette candidature."};
    await prisma.recruitmentApplicationEvent.delete({where: {id}});
    refresh(note.applicationId);
    return {success: true};
}

/**
 * Erases an application and its history, at the person's request for instance. Only for those
 * who manage the recruitments: a recruiter cannot make one disappear.
 */
export async function deleteApplication(applicationId: string): Promise<Result> {
    const id = ID.parse(applicationId);
    const access = await getAccess();
    if (!access || !can(access.permissions, "recruitments.manage")) return {error: "Seule la gestion des recrutements peut effacer une candidature."};
    await prisma.recruitmentApplication.deleteMany({where: {id}});
    revalidatePath("/app/recruitments/candidatures");
    return {success: true};
}

/**
 * Invites a retained person into Solar: their account is created with the recruitment's role
 * (or none), and they get the usual invitation e-mails. Needs, on top of handling the
 * application, the right to invite (management.manage_accounts, and roles.manage to give a role).
 */
export async function inviteApplicant(id: string): Promise<Result> {
    const found = await handled(ID.parse(id));
    if (!found) return {error: "Candidature introuvable."};
    const application = await prisma.recruitmentApplication.findUniqueOrThrow({
        where: {id},
        select: {firstName: true, lastName: true, email: true, invitedAt: true, withdrawnAt: true, recruitment: {select: {memberRole: true}}},
    });
    if (stageOf(stagesOf(found.application.recruitment.stages), found.application.stage).kind !== "accepted") {
        return {error: "Seule une candidature retenue peut être invitée."};
    }
    if (application.withdrawnAt) return {error: "La personne a retiré sa candidature."};
    if (application.invitedAt) return {error: "Cette personne est déjà invitée."};
    if (!application.email) return {error: "Pas d'adresse e-mail dans cette candidature."};
    const email = application.email.toLowerCase();
    if (await prisma.user.findUnique({where: {email}, select: {id: true}})) {
        return {error: "Un compte Solar existe déjà avec cette adresse e-mail."};
    }

    const {inviteUserAction} = await import("@/app/actions/users");
    const role = application.recruitment.memberRole;
    const result = await inviteUserAction({
        name: applicantName(application), email, roles: role ? [role] : [], requestMembership: true,
    });
    if ("error" in result && result.error) {
        return {error: result.error === "Unauthorized" ? "Vous n'avez pas le droit d'inviter cette personne avec ce rôle." : result.error};
    }
    await prisma.$transaction([
        prisma.recruitmentApplication.update({where: {id}, data: {invitedAt: new Date(), lastContactAt: new Date()}}),
        prisma.recruitmentApplicationEvent.create({data: {applicationId: id, kind: "invited", authorId: found.access.userId, content: role}}),
    ]);
    refresh(id);
    return {success: true};
}
