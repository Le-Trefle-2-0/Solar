"use server";

import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {type AudienceReport} from "@/lib/audience/report";
import {AUDIENCE_PERIODS as PERIODS, firstOwnDay, loadAudienceReport, type AudiencePeriod} from "@/lib/audience/load";
import {COUNTER_DIMENSIONS, CounterImportError, parseCounterCsv} from "@/lib/audience/counter-import";

export type {AudiencePeriod};

async function allowed(): Promise<string | null> {
    const access = await getAccess();
    if (!access) return "Votre session a expiré : reconnectez-vous.";
    if (!can(access.permissions, "management.view_audience")) return "Vous n'avez pas accès à l'audience du site.";
    return null;
}

/** Administration › Audience du site: management.view_audience */
export async function getAudienceReport(days: AudiencePeriod): Promise<{report: AudienceReport} | {error: string}> {
    const refused = await allowed();
    if (refused) return {error: refused};
    if (!PERIODS.has(days)) return {error: "Période inconnue."};
    return {report: await loadAudienceReport(days)};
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
