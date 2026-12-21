import prisma from "@/lib/prisma";
import {BOOKING_HORIZON_MS, freeStarts, type InterviewRule} from "@/lib/interviews";
import {HANDLERS, interviewRuleOf} from "@/lib/recruitments";

/*
 * The times a person can book for a recruitment's interview, from its interviewers' availability
 * and the interviews they already hold (for any recruitment). Server code only.
 */

/** Its interviews' length, and who may hold them and how many together. */
export async function interviewSetup(recruitmentId: string): Promise<{durationMin: number; rule: InterviewRule}> {
    const recruitment = await prisma.recruitment.findUnique({
        where: {id: recruitmentId},
        select: {interviewDurationMin: true, ...HANDLERS},
    });
    return {
        durationMin: recruitment?.interviewDurationMin ?? 30,
        rule: recruitment ? interviewRuleOf(recruitment) : {people: [], min: 1},
    };
}

/**
 * The free starts for this recruitment, soonest first, each with who is free then. `except`: the
 * person's own interview, when they look for another time (it frees its participants' time).
 */
export async function freeInterviewTimes(recruitmentId: string, except?: string | null, now = Date.now()) {
    const {durationMin, rule} = await interviewSetup(recruitmentId);
    const ids = rule.people.map(p => p.userId);
    if (!ids.length) return {durationMin, rule, starts: [], booked: []};
    const from = new Date(now), to = new Date(now + BOOKING_HORIZON_MS + 24 * 3600_000);
    const [availability, interviews] = await Promise.all([
        prisma.recruitmentAvailability.findMany({
            where: {userId: {in: ids}, endsAt: {gt: from}, startsAt: {lt: to}},
            select: {userId: true, startsAt: true, endsAt: true},
        }),
        prisma.recruitmentInterview.findMany({
            where: {
                participants: {some: {userId: {in: ids}}},
                startsAt: {gt: new Date(now - 24 * 3600_000), lt: to},
                ...(except ? {id: {not: except}} : {}),
            },
            select: {startsAt: true, durationMin: true, participants: {select: {userId: true}}},
        }),
    ]);
    const booked = interviews.map(i => ({startsAt: i.startsAt, durationMin: i.durationMin, userIds: i.participants.map(p => p.userId)}));
    return {durationMin, rule, starts: freeStarts(availability, booked, rule, durationMin, now), booked};
}
