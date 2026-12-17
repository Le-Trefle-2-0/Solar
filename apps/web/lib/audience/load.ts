import prisma from "@/lib/prisma";
import {buildReport, parisDay, type AudienceReport} from "@/lib/audience/report";
import {compareYears} from "@/lib/audience/history";

const DAY = 24 * 60 * 60 * 1000;
/** The periods of the page: 7, 30 and 90 days, 12 months */
export type AudiencePeriod = 7 | 30 | 90 | 365;
export const AUDIENCE_PERIODS = new Set<number>([7, 30, 90, 365]);

/** The day of our first counted visit (Paris), from which counter.dev's figures no longer count */
export async function firstOwnDay(): Promise<string | null> {
    const first = await prisma.siteVisit.findFirst({orderBy: {startedAt: "asc"}, select: {startedAt: true}});
    return first ? parisDay(first.startedAt) : null;
}

const toMap = (rows: {day: string; visits: number}[]) => new Map(rows.map(r => [r.day, r.visits]));

/**
 * The site's audience over the last days (Administration › Audience du site). No check here: the
 * callers ask for management.view_audience first (app/actions/audience.ts, the MCP tools).
 */
export async function loadAudienceReport(days: AudiencePeriod): Promise<AudienceReport> {

    const to = new Date();
    const from = new Date(to.getTime() - days * DAY);
    const before = new Date(from.getTime() - days * DAY);
    const today = parisDay(to);
    // This year and the two before, for the comparison of months
    const yearsFrom = new Date(Date.UTC(Number(today.slice(0, 4)) - 2, 0, 1) - DAY);

    const [visits, previousVisits, previousPages, first, history, ownStarts] = await Promise.all([
        prisma.siteVisit.findMany({
            where: {startedAt: {gte: from, lte: to}},
            select: {
                id: true, startedAt: true, pageCount: true, entryPath: true, source: true, referrerHost: true,
                utmSource: true, utmMedium: true, utmCampaign: true, device: true, browser: true, os: true,
                region: true, language: true,
            },
        }),
        prisma.siteVisit.count({where: {startedAt: {gte: before, lt: from}}}),
        prisma.sitePageView.count({where: {visit: {startedAt: {gte: before, lt: from}}}}),
        firstOwnDay(),
        prisma.siteHistoryDay.findMany({where: {day: {gte: parisDay(yearsFrom)}}, select: {day: true, visits: true}}),
        prisma.siteVisit.findMany({where: {startedAt: {gte: yearsFrom}}, select: {startedAt: true}}),
    ]);
    const pages = visits.length ? await prisma.sitePageView.findMany({
        where: {visit: {startedAt: {gte: from, lte: to}}},
        select: {visitId: true, position: true, path: true, durationMs: true},
    }) : [];

    const imported = toMap(history);
    const own = new Map<string, number>();
    for (const v of ownStarts) {
        const d = parisDay(v.startedAt);
        own.set(d, (own.get(d) ?? 0) + 1);
    }
    // counter.dev's visits of the previous period, on its days before ours
    const previousFrom = parisDay(before);
    const previousTo = parisDay(new Date(from.getTime() - 1));
    let previousImported = 0;
    for (const [day, n] of imported) {
        if (day >= previousFrom && day <= previousTo && (first === null || day < first)) previousImported += n;
    }

    const report = buildReport(visits, pages, {from, to}, {visits: previousVisits, pageViews: previousPages},
        {days: imported, firstOwnDay: first, previous: previousImported});
    report.years = compareYears(own, imported, first, today);
    return report;
}
