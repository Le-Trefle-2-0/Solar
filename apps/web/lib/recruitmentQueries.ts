import prisma from "@/lib/prisma";

/*
 * Recruitment reads for server components only. They return whole rows, Discord webhook and
 * contact e-mail included, so they must never sit in a "use server" file: every export of
 * such a file is a server action that a browser can call.
 */

/**
 * Every recruitment, with how many people wait for it to open (#327): open ones first, then
 * closed ones, each in the order chosen in the admin.
 */
export async function getRecruitments() {
    const rows = await prisma.recruitment.findMany({
        orderBy: [
            {enabled: "desc"},
            {order: "asc"},
            {createdAt: "desc"},
        ],
        include: {_count: {select: {waitlist: true}}},
    });
    return rows.map(({_count, ...recruitment}) => ({...recruitment, waitingCount: _count.waitlist}));
}

export async function getRecruitmentById(id: string) {
    return prisma.recruitment.findUnique({
        where: {id},
    });
}
