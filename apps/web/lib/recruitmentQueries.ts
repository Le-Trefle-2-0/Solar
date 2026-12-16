import prisma from "@/lib/prisma";
import type {Access} from "@/lib/userPermissions";
import {getOwnerId, splitRoles} from "@/lib/userPermissions";
import {awaitsAnswer, handlersOf, HANDLERS, handlesApplications, type RecruitmentStage, stagesOf, templatesOf} from "@/lib/recruitments";

/*
 * Recruitment reads for server components only. They return whole rows, Discord webhook and
 * contact e-mail included, so they must never sit in a "use server" file: every export of
 * such a file is a server action that a browser can call.
 */

/**
 * Every recruitment, with how many people wait for it to open (#327) and its applications: open
 * ones first, then closed ones, each in the order chosen in the admin.
 */
export async function getRecruitments() {
    const rows = await prisma.recruitment.findMany({
        orderBy: [
            {enabled: "desc"},
            {order: "asc"},
            {createdAt: "desc"},
        ],
        include: {
            _count: {select: {waitlist: true, applications: true}},
            interviewers: {select: {userId: true, required: true}, orderBy: {createdAt: "asc"}},
        },
    });
    return rows.map(({_count, ...recruitment}) => ({
        ...recruitment,
        stages: stagesOf(recruitment.stages),
        messageTemplates: templatesOf(recruitment.messageTemplates),
        waitingCount: _count.waitlist,
        applicationCount: _count.applications,
    }));
}

export async function getRecruitmentById(id: string) {
    return prisma.recruitment.findUnique({
        where: {id},
    });
}


const PERSON = {select: {id: true, name: true, displayUsername: true, image: true}} as const;
export const personName = (u: {name: string; displayUsername: string | null} | null | undefined) =>
    u ? u.displayUsername || u.name : "Ancien membre";

/**
 * The members who can be chosen as a pôle's responsables: those whose roles grant
 * recruitments.review (or manage every recruitment), and the owner.
 */
export async function getReviewerCandidates() {
    const roles = await prisma.role.findMany({select: {name: true, permissions: true}});
    const granting = new Set(roles.filter(r => {
        try {
            const perms = JSON.parse(r.permissions || "[]");
            return Array.isArray(perms) && perms.some(p => p === "recruitments.review" || p === "recruitments.manage" || p === "admin.sudo");
        } catch {
            return false;
        }
    }).map(r => r.name));
    const ownerId = await getOwnerId();
    const users = await prisma.user.findMany({
        // banned is null for most accounts: "not true" in SQL would leave them out
        where: {AND: [{OR: [{role: {not: null}}, ...(ownerId ? [{id: ownerId}] : [])]}, {OR: [{banned: null}, {banned: false}]}]},
        select: {id: true, name: true, displayUsername: true, image: true, role: true},
        orderBy: {name: "asc"},
    });
    return users
        .filter(u => u.id === ownerId || splitRoles(u.role).some(r => granting.has(r)))
        .map(u => ({id: u.id, name: personName(u), image: u.image}));
}

/** The recruitments whose applications this member handles, with their steps. */
async function handledRecruitments(access: Access) {
    const rows = await prisma.recruitment.findMany({
        orderBy: [{enabled: "desc"}, {order: "asc"}, {createdAt: "desc"}],
        select: {id: true, title: true, icon: true, enabled: true, stages: true, ...HANDLERS},
    });
    return rows
        .filter(r => handlesApplications(access.permissions, access.userId, handlersOf(r)))
        .map(r => ({id: r.id, title: r.title, icon: r.icon, enabled: r.enabled, stages: stagesOf(r.stages)}));
}

export type HandledRecruitment = {id: string; title: string; icon: string | null; enabled: boolean; stages: RecruitmentStage[]};

/** The applications this member handles, newest first, with the recruitments they belong to. */
export async function getApplications(access: Access) {
    const recruitments = await handledRecruitments(access);
    const applications = await prisma.recruitmentApplication.findMany({
        where: {recruitmentId: {in: recruitments.map(r => r.id)}},
        orderBy: {createdAt: "desc"},
        select: {
            id: true, recruitmentId: true, firstName: true, lastName: true, email: true, stage: true,
            createdAt: true, updatedAt: true, withdrawnAt: true,
            _count: {select: {events: {where: {kind: "note"}}}},
            // The last message either way: whether the person's waits for an answer
            events: {where: {kind: {in: ["message_in", "message_out"]}}, orderBy: {createdAt: "desc"}, take: 1, select: {kind: true, createdAt: true}},
            interview: {select: {startsAt: true}},
        },
        take: 2000,
    });
    return {
        recruitments,
        applications: applications.map(({_count, events, interview, ...a}) => ({
            ...a,
            notes: _count.events,
            awaitsAnswer: awaitsAnswer(events),
            interviewAt: interview?.startsAt ?? null,
        })),
    };
}

/** One application with its history, or null when it does not exist or is not this member's to handle. */
export async function getApplication(access: Access, id: string) {
    const application = await prisma.recruitmentApplication.findUnique({
        where: {id},
        include: {
            recruitment: {select: {id: true, title: true, icon: true, stages: true, messageTemplates: true, memberRole: true, ...HANDLERS}},
            events: {orderBy: {createdAt: "asc"}, include: {author: PERSON}},
            interview: {select: {id: true, startsAt: true, durationMin: true, teamsJoinUrl: true, participants: {select: {user: PERSON}}}},
        },
    });
    if (!application) return null;
    const {recruitment, events, interview, ...rest} = application;
    if (!handlesApplications(access.permissions, access.userId, handlersOf(recruitment))) return null;
    return {
        ...rest,
        answers: Array.isArray(rest.answers) ? rest.answers as {label: string; value: string}[] : [],
        recruitment: {
            id: recruitment.id, title: recruitment.title, icon: recruitment.icon, stages: stagesOf(recruitment.stages),
            messageTemplates: templatesOf(recruitment.messageTemplates), memberRole: recruitment.memberRole,
        },
        interview: interview ? {
            id: interview.id, startsAt: interview.startsAt, durationMin: interview.durationMin, teamsJoinUrl: interview.teamsJoinUrl,
            participants: interview.participants.map(p => ({id: p.user.id, name: personName(p.user)})),
        } : null,
        events: events.map(({author, ...e}) => ({
            ...e,
            author: author ? {id: author.id, name: personName(author), image: author.image} : null,
        })),
    };
}

/** Whether this member handles any application at all (the menu entry of the administration). */
export async function handlesAnyApplication(access: Access): Promise<boolean> {
    if (handlesApplications(access.permissions, access.userId, [])) return true;
    if (!access.permissions.includes("recruitments.review")) return false;
    const [poles, interviews] = await Promise.all([
        prisma.recruitmentCategoryMember.count({where: {userId: access.userId}}),
        prisma.recruitmentInterviewer.count({where: {userId: access.userId}}),
    ]);
    return poles + interviews > 0;
}

/**
 * The interviews page: the times this member gave (if a responsable of a pôle, or an interviewer
 * of a recruitment), and the interviews
 * to come of the recruitments they handle (everyone's for those who manage them), from a day ago.
 */
export async function getInterviewBoard(access: Access) {
    const rows = await prisma.recruitment.findMany({
        orderBy: [{enabled: "desc"}, {order: "asc"}, {createdAt: "desc"}],
        select: {id: true, title: true, ...HANDLERS},
    });
    const recruitmentIds = rows.filter(r => handlesApplications(access.permissions, access.userId, handlersOf(r))).map(r => r.id);
    const [poles, availability, interviews] = await Promise.all([
        prisma.recruitmentCategory.findMany({where: {members: {some: {userId: access.userId}}}, orderBy: {order: "asc"}, select: {id: true, name: true}}),
        prisma.recruitmentAvailability.findMany({
            where: {userId: access.userId, endsAt: {gt: new Date()}},
            orderBy: {startsAt: "asc"},
            select: {id: true, startsAt: true, endsAt: true, seriesId: true},
        }),
        prisma.recruitmentInterview.findMany({
            where: {recruitmentId: {in: recruitmentIds}, startsAt: {gte: new Date(Date.now() - 24 * 3600_000)}},
            orderBy: {startsAt: "asc"},
            select: {
                id: true, startsAt: true, durationMin: true,
                recruitment: {select: {title: true}},
                participants: {select: {user: PERSON}},
                application: {select: {id: true, firstName: true, lastName: true}},
            },
            take: 1000,
        }),
    ]);
    // What their availability is for: their pôles, and the recruitments that chose them outside one
    const forRecruitments = rows.filter(r => r.interviewers.some(i => i.userId === access.userId)
        && !r.category?.members.some(m => m.userId === access.userId)).map(r => ({id: r.id, name: r.title}));
    return {
        poles: [...poles, ...forRecruitments],
        availability,
        interviews: interviews.map(i => ({
            ...i,
            recruitment: i.recruitment.title,
            participants: i.participants.map(p => ({id: p.user.id, name: personName(p.user)})),
        })),
    };
}

/** The pôles, with their responsables, for the recruitments' page. */
export async function getCategories() {
    const rows = await prisma.recruitmentCategory.findMany({
        orderBy: [{order: "asc"}, {name: "asc"}],
        select: {id: true, name: true, members: {select: {userId: true}, orderBy: {createdAt: "asc"}}, _count: {select: {recruitments: true}}},
    });
    return rows.map(({members, _count, ...c}) => ({...c, memberIds: members.map(m => m.userId), recruitmentCount: _count.recruitments}));
}

/** The roles a retained person can be invited with (the hidden default role "none" aside), highest first. */
export async function getMemberRoles(): Promise<string[]> {
    const roles = await prisma.role.findMany({where: {name: {not: "none"}}, orderBy: {weight: "desc"}, select: {name: true}});
    return roles.map(r => r.name);
}
