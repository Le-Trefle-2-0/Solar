"use server";

import {revalidatePath} from "next/cache";
import {z} from "zod";
import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {HANDLERS, handlersOf, handlesApplications} from "@/lib/recruitments";
import {randomUUID} from "crypto";
import {AVAILABILITY_HORIZON_MS, MAX_AVAILABILITY_MS, mergeAvailability, parisTime, repeatDays} from "@/lib/interviews";
import {INTERVIEW_REF, mailInterview} from "@/lib/interviewMail";

/*
 * Interviews, for those who hold them (pôles' responsables, recruitments' interviewers): the times
 * they are free (the person books inside them),
 * and cancelling a booked interview (the person is told, and may book another).
 */

type Result = {success: true} | {error: string};
const ID = z.string().min(1).max(64);

const refresh = () => {
    revalidatePath("/app/recruitments/entretiens");
    revalidatePath("/app/recruitments/candidatures");
};

/** A responsable of a pôle, or an interviewer of a recruitment, holding recruitments.review or manage. */
async function interviewer() {
    const access = await getAccess();
    if (!access || (!can(access.permissions, "recruitments.review") && !can(access.permissions, "recruitments.manage"))) return null;
    const [pole, recruitment] = await Promise.all([
        prisma.recruitmentCategoryMember.findFirst({where: {userId: access.userId}, select: {userId: true}}),
        prisma.recruitmentInterviewer.findFirst({where: {userId: access.userId}, select: {userId: true}}),
    ]);
    return pole || recruitment ? access : null;
}

const availabilitySchema = z.object({
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    from: z.string().regex(/^\d{2}:\d{2}$/),
    to: z.string().regex(/^\d{2}:\d{2}$/),
    /** Repeated on these weekdays (0 = Sunday), until this day included */
    repeat: z.object({
        weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
        until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }).nullable(),
});

/**
 * Adds a time this interviewer is free ("demain de 9 h à 18 h"), or the same hours repeated on
 * some weekdays until a day ("chaque lundi et jeudi jusqu'au 31 janvier"), each merged with those of
 * theirs it touches. At most a day long, in the future, within four months.
 */
export async function addAvailability(input: z.input<typeof availabilitySchema>): Promise<Result & {added?: number}> {
    const access = await interviewer();
    if (!access) return {error: "Vous ne faites passer aucun entretien."};
    const parsed = availabilitySchema.safeParse(input);
    if (!parsed.success) return {error: "Disponibilité invalide."};
    const {day, from, to, repeat} = parsed.data;
    const days = repeat ? repeatDays(day, repeat.weekdays, repeat.until) : [day];
    if (!days.length) return {error: repeat ? "Aucun de ces jours ne tombe avant la date de fin." : "Disponibilité invalide."};

    const ranges: {start: Date; end: Date}[] = [];
    for (const d of days) {
        const start = parisTime(d, from), end = parisTime(d, to);
        if (!start || !end || end <= start) return {error: "L'heure de fin doit suivre celle du début."};
        if (end.getTime() - start.getTime() > MAX_AVAILABILITY_MS) return {error: "Une disponibilité dure au plus une journée."};
        if (start.getTime() > Date.now() + AVAILABILITY_HORIZON_MS) {
            if (!ranges.length) return {error: "Les disponibilités se donnent au plus quatre mois à l'avance."};
            break;
        }
        // A repetition starting today in the past: only its days to come
        if (end.getTime() <= Date.now()) {
            if (!repeat) return {error: "Ce moment est déjà passé."};
            continue;
        }
        ranges.push({start, end});
    }
    if (!ranges.length) return {error: "Ces moments sont déjà passés."};

    const seriesId = ranges.length > 1 ? randomUUID() : null;
    await prisma.$transaction(async tx => {
        for (const {start, end} of ranges) {
            const existing = await tx.recruitmentAvailability.findMany({
                where: {userId: access.userId, endsAt: {gte: new Date(start.getTime() - MAX_AVAILABILITY_MS)}, startsAt: {lte: new Date(end.getTime() + MAX_AVAILABILITY_MS)}},
                select: {id: true, startsAt: true, endsAt: true},
            });
            const merged = mergeAvailability(existing, {startsAt: start, endsAt: end});
            await tx.recruitmentAvailability.deleteMany({where: {id: {in: merged.replaces}, userId: access.userId}});
            await tx.recruitmentAvailability.create({data: {userId: access.userId, startsAt: merged.startsAt, endsAt: merged.endsAt, seriesId}});
        }
    });
    refresh();
    return {success: true, added: ranges.length};
}

/**
 * Removes one of this interviewer's availabilities, or every one to come of its series. The
 * interviews already booked in them stay.
 */
export async function deleteAvailability(id: string, wholeSeries = false): Promise<Result> {
    const access = await getAccess();
    if (!access) return {error: "Non autorisé"};
    const found = await prisma.recruitmentAvailability.findFirst({where: {id: ID.parse(id), userId: access.userId}, select: {id: true, seriesId: true}});
    if (!found) return {success: true};
    await prisma.recruitmentAvailability.deleteMany({
        where: wholeSeries && found.seriesId
            ? {seriesId: found.seriesId, userId: access.userId, endsAt: {gt: new Date()}}
            : {id: found.id},
    });
    refresh();
    return {success: true};
}

/** Cancels a booked interview: the person is told (with the reason), and free to book another time. */
export async function cancelInterview(interviewId: string, reason: string): Promise<Result> {
    const access = await getAccess();
    if (!access) return {error: "Non autorisé"};
    const interview = await prisma.recruitmentInterview.findUnique({
        where: {id: ID.parse(interviewId)},
        select: {
            ...INTERVIEW_REF, applicationId: true,
            recruitment: {select: HANDLERS},
        },
    });
    if (!interview || !handlesApplications(access.permissions, access.userId, handlersOf(interview.recruitment))) {
        return {error: "Cet entretien n'existe plus."};
    }
    const why = typeof reason === "string" ? reason.trim().slice(0, 300) : "";

    await prisma.$transaction([
        prisma.recruitmentApplicationEvent.create({
            data: {applicationId: interview.applicationId, kind: "cancelled", authorId: access.userId, content: why || "par l'équipe"},
        }),
        prisma.recruitmentInterview.delete({where: {id: interview.id}}),
    ]);
    await mailInterview(interview, interview.applicationId, "cancelled", why || undefined);
    refresh();
    revalidatePath(`/app/recruitments/candidatures/${interview.applicationId}`);
    return {success: true};
}
