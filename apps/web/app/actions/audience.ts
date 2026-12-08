"use server";

import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {buildReport, parisDay, type AudienceReport} from "@/lib/audience/report";
import {compareYears} from "@/lib/audience/history";
import {COUNTER_DIMENSIONS, CounterImportError, parseCounterCsv} from "@/lib/audience/counter-import";

const DAY = 24 * 60 * 60 * 1000;
/** The periods of the page: 7, 30 and 90 days, 12 months */
export type AudiencePeriod = 7 | 30 | 90 | 365;
const PERIODS = new Set<number>([7, 30, 90, 365]);

async function allowed(): Promise<string | null> {
    const access = await getAccess();
    if (!access) return "Votre session a expiré : reconnectez-vous.";
    if (!can(access.permissions, "management.view_audience")) return "Vous n'avez pas accès à l'audience du site.";
    return null;
}

/** The day of our first counted visit (Paris), from which counter.dev's figures no longer count */
async function firstOwnDay(): Promise<string | null> {
    const first = await prisma.siteVisit.findFirst({orderBy: {startedAt: "asc"}, select: {startedAt: true}});
    return first ? parisDay(first.startedAt) : null;
}

const toMap = (rows: {day: string; visits: number}[]) => new Map(rows.map(r => [r.day, r.visits]));

/** Administration › Audience du site: management.view_audience */
export async function getAudienceReport(days: AudiencePeriod): Promise<{report: AudienceReport} | {error: string}> {
    const refused = await allowed();
    if (refused) return {error: refused};
    if (!PERIODS.has(days)) return {error: "Période inconnue."};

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
    return {report};
}

export type CounterHistory = {
    days: number;
    visits: number;
    from: string | null;
    to: string | null;
    /** The day our own count began, from which counter.dev's figures are no longer used */
    firstOwnDay: string | null;
    dimensions: {dimension: string; label: string; rows: {key: string; count: number}[]; total: number}[];
};

/** Administration › Audience du site › Historique: what was imported from counter.dev */
export async function getCounterHistory(): Promise<{history: CounterHistory} | {error: string}> {
    const refused = await allowed();
    if (refused) return {error: refused};
    const [summary, first, last, totals, own] = await Promise.all([
        prisma.siteHistoryDay.aggregate({_count: true, _sum: {visits: true}}),
        prisma.siteHistoryDay.findFirst({orderBy: {day: "asc"}, select: {day: true}}),
        prisma.siteHistoryDay.findFirst({orderBy: {day: "desc"}, select: {day: true}}),
        prisma.siteHistoryTotal.findMany({orderBy: {count: "desc"}}),
        firstOwnDay(),
    ]);
    const dimensions = Object.entries(COUNTER_DIMENSIONS).map(([dimension, label]) => {
        const rows = totals.filter(t => t.dimension === dimension);
        return {dimension, label, rows: rows.slice(0, 15).map(r => ({key: r.key, count: r.count})), total: rows.reduce((n, r) => n + r.count, 0)};
    }).filter(d => d.rows.length);
    return {
        history: {
            days: summary._count, visits: summary._sum.visits ?? 0, from: first?.day ?? null, to: last?.day ?? null,
            firstOwnDay: own, dimensions,
        },
    };
}

export type CounterImportResult = {days: number; visits: number; from: string; to: string; totalsReplaced: boolean; skipped: number};

/**
 * Imports counter.dev's CSV export: the visits of each day in it replace those already imported for
 * the same days. Its totals (sites, pages, countries…) replace the stored ones when the file goes
 * back at least as far as the history already imported (an export of « All »), not for a shorter period.
 */
export async function importCounterHistory(csv: string): Promise<{result: CounterImportResult} | {error: string}> {
    const refused = await allowed();
    if (refused) return {error: refused};
    if (typeof csv !== "string") return {error: "Fichier illisible."};

    let parsed;
    try {
        parsed = parseCounterCsv(csv);
    } catch (e) {
        if (e instanceof CounterImportError) return {error: e.message};
        throw e;
    }
    const days = [...parsed.days].sort(([a], [b]) => a.localeCompare(b));
    const from = days[0][0];
    const to = days[days.length - 1][0];
    const oldest = await prisma.siteHistoryDay.findFirst({orderBy: {day: "asc"}, select: {day: true}});
    const totalsReplaced = parsed.totals.length > 0 && (!oldest || from <= oldest.day);

    await prisma.$transaction(async tx => {
        await tx.siteHistoryDay.deleteMany({where: {day: {in: days.map(([d]) => d)}}});
        await tx.siteHistoryDay.createMany({data: days.map(([day, visits]) => ({day, visits}))});
        if (totalsReplaced) {
            await tx.siteHistoryTotal.deleteMany({});
            for (let i = 0; i < parsed.totals.length; i += 1000) {
                await tx.siteHistoryTotal.createMany({data: parsed.totals.slice(i, i + 1000)});
            }
        }
    }, {timeout: 30_000});

    return {
        result: {
            days: days.length, visits: days.reduce((n, [, v]) => n + v, 0), from, to, totalsReplaced, skipped: parsed.skipped,
        },
    };
}

/** Erases everything imported from counter.dev (our own visits stay) */
export async function deleteCounterHistory(): Promise<{ok: true} | {error: string}> {
    const refused = await allowed();
    if (refused) return {error: refused};
    await prisma.$transaction([prisma.siteHistoryDay.deleteMany({}), prisma.siteHistoryTotal.deleteMany({})]);
    return {ok: true};
}
