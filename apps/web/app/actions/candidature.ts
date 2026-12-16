"use server";

import prisma from "@/lib/prisma";
import {revalidatePath} from "next/cache";
import {isValidApplicationLink} from "@/lib/security/applicationLink";
import {allowPublicAction, TOO_MANY_REQUESTS} from "@/lib/security/actionRateLimit";
import {applicantName, MAX_MESSAGE_LENGTH, stageOf, stagesOf} from "@/lib/recruitments";
import {mailRecruitment} from "@/lib/recruitmentMail";
import {escapeHtml} from "@/lib/security/escape";
import {canChange, pickParticipants, slotDay, slotEnd, slotLabel} from "@/lib/interviews";
import {freeInterviewTimes} from "@/lib/interviewBooking";
import {INTERVIEW_REF, mailInterview} from "@/lib/interviewMail";

/*
 * What the person does from their private link (/candidature/<id>?s=<signature>), without an
 * account: answer the recruiters, book or cancel their interview, withdraw their application. The signature is checked on every
 * action; nothing here reveals another application.
 */

type Result = {success: true} | {error: string};
const GONE = "Ce lien n'est plus valable : la candidature a pu être effacée.";

async function linked(id: unknown, signature: unknown) {
    if (!isValidApplicationLink(id, signature)) return null;
    return prisma.recruitmentApplication.findUnique({
        where: {id},
        select: {
            id: true, firstName: true, lastName: true, withdrawnAt: true,
            recruitment: {select: {title: true, contactEmail: true}},
        },
    });
}

/** The person answers: kept in the application, and the recruitment's inbox is told. */
export async function replyToRecruiters(id: string, signature: string, content: string): Promise<Result> {
    if (!await allowPublicAction("applicationReply")) return {error: TOO_MANY_REQUESTS};
    const application = await linked(id, signature);
    if (!application) return {error: GONE};
    if (application.withdrawnAt) return {error: "Vous avez retiré cette candidature."};
    const text = typeof content === "string" ? content.trim() : "";
    if (!text) return {error: "Votre message est vide."};
    if (text.length > MAX_MESSAGE_LENGTH) return {error: "Un message fait 5 000 caractères au plus."};

    await prisma.$transaction([
        prisma.recruitmentApplicationEvent.create({data: {applicationId: application.id, kind: "message_in", content: text}}),
        prisma.recruitmentApplication.update({where: {id: application.id}, data: {lastContactAt: new Date()}}),
    ]);
    const name = applicantName(application);
    await mailRecruitment(application.recruitment.contactEmail, application.id, `[Recrutement] ${name} vous a répondu`,
        `<strong>${escapeHtml(name)}</strong> a répondu au sujet de sa candidature « ${escapeHtml(application.recruitment.title)} ».`);
    revalidatePath(`/candidature/${application.id}`);
    revalidatePath(`/app/recruitments/candidatures/${application.id}`);
    return {success: true};
}

/** The person withdraws: recruiters see it, nothing more is sent to them, a booked interview is freed. */
export async function withdrawApplication(id: string, signature: string): Promise<Result> {
    if (!await allowPublicAction("applicationReply")) return {error: TOO_MANY_REQUESTS};
    const application = await linked(id, signature);
    if (!application) return {error: GONE};
    if (application.withdrawnAt) return {success: true};

    const interview = await prisma.recruitmentInterview.findFirst({
        where: {applicationId: application.id, startsAt: {gt: new Date()}},
        select: INTERVIEW_REF,
    });
    await prisma.$transaction([
        prisma.recruitmentApplication.update({where: {id: application.id}, data: {withdrawnAt: new Date(), lastContactAt: new Date()}}),
        prisma.recruitmentApplicationEvent.create({data: {applicationId: application.id, kind: "withdrawn"}}),
        prisma.recruitmentInterview.deleteMany({where: {applicationId: application.id, startsAt: {gt: new Date()}}}),
    ]);
    const name = applicantName(application);
    await mailRecruitment(application.recruitment.contactEmail, application.id, `[Recrutement] ${name} a retiré sa candidature`,
        `<strong>${escapeHtml(name)}</strong> a retiré sa candidature « ${escapeHtml(application.recruitment.title)} ».`);
    // Out of the team's calendars too
    if (interview) await mailInterview(interview, application.id, "cancelled", "candidature retirée");
    revalidatePath(`/candidature/${application.id}`);
    revalidatePath(`/app/recruitments/candidatures/${application.id}`);
    return {success: true};
}

/**
 * Books an interview at one of the free times (when enough of the recruitment's interviewers are
 * free together), or moves it there. Only at an interview step, at least 12 hours ahead. Who holds
 * it: the required interviewers, then the least busy of the others; their time is checked again
 * under a lock, so two people never get the same one.
 */
export async function bookInterview(id: string, signature: string, startsAt: string): Promise<Result> {
    if (!await allowPublicAction("applicationReply")) return {error: TOO_MANY_REQUESTS};
    const application = await linked(id, signature);
    if (!application) return {error: GONE};
    if (application.withdrawnAt) return {error: "Vous avez retiré cette candidature."};
    const full = await prisma.recruitmentApplication.findUniqueOrThrow({
        where: {id: application.id},
        select: {
            stage: true, recruitmentId: true, recruitment: {select: {stages: true}},
            interview: {select: INTERVIEW_REF},
        },
    });
    if (stageOf(stagesOf(full.recruitment.stages), full.stage).kind !== "interview") return {error: "Votre candidature n'en est pas à l'entretien."};
    const start = new Date(typeof startsAt === "string" ? startsAt : "");
    if (Number.isNaN(start.getTime())) return {error: "Ce moment n'est pas valable."};
    if (full.interview?.startsAt.getTime() === start.getTime()) return {success: true};
    if (full.interview && !canChange(full.interview)) return {error: "Votre entretien est dans moins de deux heures : il ne peut plus être déplacé."};

    const TAKEN = "Ce moment vient d'être pris, ou n'est plus proposé. Choisissez-en un autre.";
    const {durationMin, rule, starts, booked} = await freeInterviewTimes(full.recruitmentId, full.interview?.id);
    const free = starts.find(f => f.startsAt.getTime() === start.getTime());
    if (!free) return {error: TAKEN};
    const participants = pickParticipants(rule, free.free, booked, slotDay({startsAt: start, durationMin}));
    if (!participants?.length) return {error: TAKEN};

    const created = await prisma.$transaction(async tx => {
        // One booking at a time per member: their rows are locked (always in the same order) until this one is written
        for (const userId of [...participants].sort()) await tx.$queryRaw`SELECT id FROM user WHERE id = ${userId} FOR UPDATE`;
        const near = await tx.recruitmentInterview.findMany({
            where: {
                participants: {some: {userId: {in: participants}}},
                id: full.interview ? {not: full.interview.id} : undefined,
                startsAt: {lt: new Date(start.getTime() + durationMin * 60_000), gt: new Date(start.getTime() - 4 * 3600_000)},
            },
            select: {startsAt: true, durationMin: true},
        });
        if (near.some(clash => slotEnd(clash).getTime() > start.getTime())) return null;
        if (full.interview) await tx.recruitmentInterview.delete({where: {id: full.interview.id}});
        const interview = await tx.recruitmentInterview.create({
            data: {
                recruitmentId: full.recruitmentId, applicationId: application.id, startsAt: start, durationMin,
                participants: {create: participants.map(userId => ({userId}))},
            },
            select: {id: true},
        });
        await tx.recruitmentApplicationEvent.create({data: {applicationId: application.id, kind: "booked", content: slotLabel({startsAt: start, durationMin})}});
        await tx.recruitmentApplication.update({where: {id: application.id}, data: {lastContactAt: new Date()}});
        return interview;
    });
    if (!created) return {error: TAKEN};

    if (full.interview) await mailInterview(full.interview, application.id, "cancelled", "remplacé par un autre moment");
    await mailInterview(created.id, application.id, "booked");
    revalidatePath(`/candidature/${application.id}`);
    revalidatePath(`/app/recruitments/candidatures/${application.id}`);
    revalidatePath("/app/recruitments/entretiens");
    return {success: true};
}

/** The person cancels their interview (until two hours before): the slot is free again. */
export async function cancelMyInterview(id: string, signature: string): Promise<Result> {
    if (!await allowPublicAction("applicationReply")) return {error: TOO_MANY_REQUESTS};
    const application = await linked(id, signature);
    if (!application) return {error: GONE};
    const slot = await prisma.recruitmentInterview.findUnique({where: {applicationId: application.id}, select: INTERVIEW_REF});
    if (!slot) return {success: true};
    if (!canChange(slot)) return {error: "Votre entretien est dans moins de deux heures : écrivez plutôt à l'équipe."};
    await prisma.$transaction([
        prisma.recruitmentInterview.delete({where: {id: slot.id}}),
        prisma.recruitmentApplicationEvent.create({data: {applicationId: application.id, kind: "cancelled", content: "par la personne"}}),
    ]);
    await mailInterview(slot, application.id, "cancelled", `annulé par ${applicantName(application)}`);
    revalidatePath(`/candidature/${application.id}`);
    revalidatePath(`/app/recruitments/candidatures/${application.id}`);
    revalidatePath("/app/recruitments/entretiens");
    return {success: true};
}
