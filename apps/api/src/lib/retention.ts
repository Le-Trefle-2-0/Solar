import {prisma} from '../prisma.js';
import {purgeApplications} from './recruitmentInterviews.js';
import {purgeLateness} from './lateness.js';
import {purgeOrphanAttachments} from './attachments.js';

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

/** The days a member used Solar (their « pense à te reposer » message) are kept 30 days. */
export const ACTIVE_DAYS_KEPT = 30;

export async function purgeActiveDays(now = new Date()): Promise<number> {
    const before = new Date(now.getTime() - ACTIVE_DAYS_KEPT * 24 * 3600_000);
    return (await prisma.activeDay.deleteMany({where: {day: {lt: before}}})).count;
}

/**
 * The public site's visit statistics (Audience du site) are kept 25 months, as its privacy policy
 * says, the most the CNIL allows: a month compared with the same one the two years before. The pages go with their visit.
 */
export const SITE_VISITS_KEPT_MONTHS = 25;

export async function purgeSiteVisits(now = new Date()): Promise<number> {
    const before = new Date(now);
    before.setMonth(before.getMonth() - SITE_VISITS_KEPT_MONTHS);
    return (await prisma.siteVisit.deleteMany({where: {startedAt: {lt: before}}})).count;
}

export function startRetentionJobs() {
    const run = () => Promise.all([purgeMembershipRecords(), purgeActiveDays(), purgeSiteVisits(), purgeApplications(), purgeLateness(), purgeOrphanAttachments()])
        .then(([n]) => {
            if (n) console.log(`[retention] ${n} former volunteer record(s) erased after 5 years`);
        })
        .catch(e => console.warn('[retention]', e));
    void run();
    return setInterval(run, CHECK_MS);
}
