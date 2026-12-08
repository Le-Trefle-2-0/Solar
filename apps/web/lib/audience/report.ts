import type {Device, Source} from "./classify";
import type {DailyVisits, YearComparison} from "./history";

/**
 * Audience du site: the figures of a period, computed from its visits and their pages. Pure, tested
 * on its own (report.test.ts); app/actions/audience.ts reads the rows.
 */

export type VisitInput = {
    id: string; startedAt: Date; pageCount: number; entryPath: string; source: string; referrerHost: string | null;
    utmSource: string | null; utmMedium: string | null; utmCampaign: string | null; device: string;
    browser: string | null; os: string | null; region: string | null; language: string | null;
};
export type PageInput = {visitId: string; position: number; path: string; durationMs: number | null};

export type Count = {key: string; count: number};

export type PageStat = {
    path: string; views: number; visits: number; entries: number; exits: number;
    /** Average time on screen, in seconds, of the views that reported one */
    avgSeconds: number | null;
};

/** From a page (null: the visit begins) to the next (null: the visit ends) */
export type Transition = {from: string | null; to: string | null; count: number};

/**
 * The visits that began on a page, by the pages they saw next in order (a reload of the same page
 * counted once): their first FLOW_STEPS pages, and whether the visit ended there or went on.
 */
export type EntryFlow = {entry: string; visits: number; sequences: {pages: string[]; ended: boolean; count: number}[]};

/** The pages a flow chart follows: the first page and the three after it */
export const FLOW_STEPS = 4;
/** The first pages offered in the flow chart, the most frequent */
const FLOW_ENTRIES = 15;

export type AudienceReport = {
    from: string;
    to: string;
    totals: {
        visits: number; pageViews: number; pagesPerVisit: number;
        /** Share of the visits that saw one page only, 0 to 1 */
        bounceRate: number;
        /** Average time a visit's pages were on screen, in seconds */
        avgVisitSeconds: number | null;
    };
    previous: {visits: number; pageViews: number};
    /** Visits counted by counter.dev on the days before ours (imported), in the period and the one before */
    imported: {visits: number; previous: number};
    /** visits: ours; imported: counter.dev's, on the days before our first visit */
    days: {day: string; visits: number; pageViews: number; imported: number}[];
    /** This year's months and the two years before (filled in by app/actions/audience.ts) */
    years: YearComparison | null;
    hours: {hour: number; visits: number}[];
    sources: {source: Source; count: number}[];
    referrers: {host: string; source: string; count: number}[];
    campaigns: {source: string | null; medium: string | null; campaign: string | null; count: number}[];
    pages: PageStat[];
    entryPages: Count[];
    transitions: Transition[];
    journeys: {pages: string[]; count: number}[];
    /** For the most frequent first pages: the visits' next pages, for the flow chart */
    entryFlows: EntryFlow[];
    devices: {device: Device; count: number}[];
    browsers: Count[];
    os: Count[];
    regions: Count[];
    languages: Count[];
};

const TIME_ZONE = "Europe/Paris";
const dayFormat = new Intl.DateTimeFormat("fr-CA", {timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit"});
const hourFormat = new Intl.DateTimeFormat("fr-FR", {timeZone: TIME_ZONE, hour: "2-digit", hourCycle: "h23"});

/** The day (YYYY-MM-DD) in France */
export const parisDay = (d: Date) => dayFormat.format(d);

function tally<T>(items: T[], key: (item: T) => string | null | undefined, limit = Infinity): Count[] {
    const counts = new Map<string, number>();
    for (const item of items) {
        const k = key(item) ?? "";
        counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return [...counts].map(([k, count]) => ({key: k, count}))
        .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
        .slice(0, limit);
}

/** Every day of the period, those without a visit included (for the chart) */
function daysBetween(from: Date, to: Date): string[] {
    const days: string[] = [];
    const last = parisDay(to);
    for (let t = from.getTime(); days.length < 800; t += 24 * 3600_000) {
        const day = parisDay(new Date(t));
        if (days[days.length - 1] !== day) days.push(day);
        if (day >= last) break;
    }
    return days;
}

const JOURNEY_LENGTH = 4;

export function buildReport(
    visits: VisitInput[], pages: PageInput[], period: {from: Date; to: Date}, previous: {visits: number; pageViews: number},
    history: {days: DailyVisits; firstOwnDay: string | null; previous: number} = {days: new Map(), firstOwnDay: null, previous: 0},
): AudienceReport {
    const visitIds = new Set(visits.map(v => v.id));
    const byVisit = new Map<string, PageInput[]>();
    for (const p of pages) {
        if (!visitIds.has(p.visitId)) continue;
        const list = byVisit.get(p.visitId) ?? [];
        list.push(p);
        byVisit.set(p.visitId, list);
    }
    for (const list of byVisit.values()) list.sort((a, b) => a.position - b.position);
    const kept = [...byVisit.values()].flat();

    // Totals
    const pageViews = kept.length;
    const visitSeconds = [...byVisit.values()]
        .map(list => list.filter(p => p.durationMs !== null))
        .filter(list => list.length)
        .map(list => list.reduce((s, p) => s + (p.durationMs ?? 0), 0) / 1000);

    // Over time
    // counter.dev's figures on the days before our first visit, never on a day we counted
    const importedOf = (day: string) => history.firstOwnDay === null || day < history.firstOwnDay ? history.days.get(day) ?? 0 : 0;
    const perDay = new Map(daysBetween(period.from, period.to).map(d => [d, {visits: 0, pageViews: 0, imported: importedOf(d)}]));
    const visitDay = new Map(visits.map(v => [v.id, parisDay(v.startedAt)]));
    for (const v of visits) {
        const d = perDay.get(parisDay(v.startedAt));
        if (d) d.visits++;
    }
    for (const p of kept) {
        const d = perDay.get(visitDay.get(p.visitId) ?? "");
        if (d) d.pageViews++;
    }
    const hours = Array.from({length: 24}, (_, hour) => ({hour, visits: 0}));
    for (const v of visits) {
        // "10 h" in French: the number only
        const hour = Number(hourFormat.formatToParts(v.startedAt).find(part => part.type === "hour")?.value ?? 0) % 24;
        hours[hour].visits++;
    }

    // Pages
    const pageStats = new Map<string, {views: number; visits: Set<string>; entries: number; exits: number; ms: number; timed: number}>();
    const stat = (path: string) => {
        let s = pageStats.get(path);
        if (!s) pageStats.set(path, s = {views: 0, visits: new Set(), entries: 0, exits: 0, ms: 0, timed: 0});
        return s;
    };
    const transitions = new Map<string, Transition>();
    const step = (from: string | null, to: string | null) => {
        const key = `${from ?? ""}\u0000${to ?? ""}`;
        const t = transitions.get(key);
        if (t) t.count++;
        else transitions.set(key, {from, to, count: 1});
    };
    const journeys = new Map<string, {pages: string[]; count: number}>();
    const flows = new Map<string, Map<string, {pages: string[]; ended: boolean; count: number}>>();
    for (const list of byVisit.values()) {
        list.forEach((p, i) => {
            const s = stat(p.path);
            s.views++;
            s.visits.add(p.visitId);
            if (p.durationMs !== null) {
                s.ms += p.durationMs;
                s.timed++;
            }
            if (i === 0) s.entries++;
            if (i === list.length - 1) s.exits++;
            step(i === 0 ? null : list[i - 1].path, p.path);
        });
        if (list.length) step(list[list.length - 1].path, null);
        // The visit's first pages, a reload of the same page counted once
        const seen = list.map(p => p.path).filter((path, i, all) => i === 0 || all[i - 1] !== path);
        const seq = seen.slice(0, JOURNEY_LENGTH);
        const key = seq.join("\u0000");
        const j = journeys.get(key);
        if (j) j.count++;
        else journeys.set(key, {pages: seq, count: 1});
        if (seq.length) {
            // The same for the flow chart, with whether the visit ended within these pages
            const ended = seen.length <= FLOW_STEPS;
            const byEntry = flows.get(seq[0]) ?? new Map<string, {pages: string[]; ended: boolean; count: number}>();
            const flowKey = `${key}\u0000${ended}`;
            const f = byEntry.get(flowKey);
            if (f) f.count++;
            else byEntry.set(flowKey, {pages: seq, ended, count: 1});
            flows.set(seq[0], byEntry);
        }
    }

    // Sources
    const referrers = new Map<string, {host: string; source: string; count: number}>();
    for (const v of visits) {
        if (!v.referrerHost) continue;
        const r = referrers.get(v.referrerHost);
        if (r) r.count++;
        else referrers.set(v.referrerHost, {host: v.referrerHost, source: v.source, count: 1});
    }
    const campaigns = new Map<string, {source: string | null; medium: string | null; campaign: string | null; count: number}>();
    for (const v of visits) {
        if (!v.utmSource && !v.utmMedium && !v.utmCampaign) continue;
        const key = [v.utmSource, v.utmMedium, v.utmCampaign].join("\u0000");
        const c = campaigns.get(key);
        if (c) c.count++;
        else campaigns.set(key, {source: v.utmSource, medium: v.utmMedium, campaign: v.utmCampaign, count: 1});
    }

    const byCount = <T extends {count: number}>(list: Iterable<T>, limit: number) => [...list].sort((a, b) => b.count - a.count).slice(0, limit);

    return {
        from: period.from.toISOString(),
        to: period.to.toISOString(),
        totals: {
            visits: visits.length,
            pageViews,
            pagesPerVisit: visits.length ? pageViews / visits.length : 0,
            bounceRate: visits.length ? [...byVisit.values()].filter(l => new Set(l.map(p => p.path)).size === 1).length / visits.length : 0,
            avgVisitSeconds: visitSeconds.length ? visitSeconds.reduce((a, b) => a + b, 0) / visitSeconds.length : null,
        },
        previous,
        imported: {visits: [...perDay.values()].reduce((n, d) => n + d.imported, 0), previous: history.previous},
        years: null,
        days: [...perDay].map(([day, d]) => ({day, ...d})),
        hours,
        sources: tally(visits, v => v.source).map(c => ({source: c.key as Source, count: c.count})),
        referrers: byCount(referrers.values(), 30),
        campaigns: byCount(campaigns.values(), 30),
        pages: [...pageStats].map(([path, s]) => ({
            path, views: s.views, visits: s.visits.size, entries: s.entries, exits: s.exits,
            avgSeconds: s.timed ? s.ms / s.timed / 1000 : null,
        })).sort((a, b) => b.views - a.views || a.path.localeCompare(b.path)),
        entryPages: tally(visits, v => v.entryPath, 30),
        transitions: byCount(transitions.values(), 2000),
        journeys: byCount(journeys.values(), 20),
        entryFlows: [...flows].map(([entry, sequences]) => ({
            entry,
            visits: [...sequences.values()].reduce((n, f) => n + f.count, 0),
            sequences: byCount(sequences.values(), Infinity),
        })).sort((a, b) => b.visits - a.visits).slice(0, FLOW_ENTRIES),
        devices: tally(visits, v => v.device).map(c => ({device: c.key as Device, count: c.count})),
        browsers: tally(visits, v => v.browser, 12),
        os: tally(visits, v => v.os, 12),
        regions: tally(visits, v => v.region, 30),
        languages: tally(visits, v => v.language, 20),
    };
}
