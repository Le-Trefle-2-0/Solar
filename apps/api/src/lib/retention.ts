import {prisma} from '../prisma.js';

/**
 * The register of former volunteers (MembershipRecord) keeps their registration and signatures
 * 5 years after they left, as the volunteers' privacy notice says; then both are erased. Checked
 * every hour (and at start): a record is gone within the hour of its date.
 */

const CHECK_MS = 60 * 60 * 1000;

/** Erases the records due by `now`, with the signatures of those accounts. Returns how many. */
export async function purgeMembershipRecords(now = new Date()): Promise<number> {
    const due = await prisma.membershipRecord.findMany({where: {purgeAfter: {lte: now}}, select: {id: true, userId: true}});
    if (!due.length) return 0;
    const userIds = due.map(r => r.userId);
    await prisma.$transaction([
        prisma.documentAcceptance.deleteMany({where: {userId: {in: userIds}}}),
        prisma.membershipRecord.deleteMany({where: {id: {in: due.map(r => r.id)}}}),
    ]);
    return due.length;
}

export function startRetentionJobs() {
    const run = () => purgeMembershipRecords()
        .then(n => {
            if (n) console.log(`[retention] ${n} former volunteer record(s) erased after 5 years`);
        })
        .catch(e => console.warn('[retention]', e));
    void run();
    return setInterval(run, CHECK_MS);
}
