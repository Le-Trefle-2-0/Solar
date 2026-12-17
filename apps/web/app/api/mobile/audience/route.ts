import {getAudienceReport, type AudiencePeriod} from "@/app/actions/audience";
import {DEVICE_LABELS, languageLabel, regionLabel, SOURCE_LABELS, type Source} from "@/lib/audience/classify";
import {json, mobileSession} from "@/lib/mobileRoute";

/** A line of a ranking, written out for the app: what it is, how many, and a detail under it. */
export type AudienceRow = {label: string; count: number; detail?: string};

const PERIODS = [7, 30, 90, 365];
/** The longest rankings the app shows */
const MAX_ROWS = 20;

const pageName = (path: string) => path === "/" ? "Accueil (/)" : path;
const sourceName = (source: string) => SOURCE_LABELS[source as Source] ?? source;

function duration(seconds: number | null): string {
    if (seconds === null) return "—";
    const s = Math.round(seconds);
    if (s < 60) return `${s} s`;
    return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}

/**
 * Administration › Audience du site in the mobile app: the website's report (app/actions/audience.ts,
 * management.view_audience), its rankings already written out (sources, regions, languages named as
 * on the website) and shortened to what a phone shows. Without the journeys' flow chart.
 */
export async function GET(req: Request) {
    if (!await mobileSession(req)) return json({error: "unauthorized"}, 401);
    const days = Number(new URL(req.url).searchParams.get("days") ?? 30);
    if (!PERIODS.includes(days)) return json({error: "Période inconnue."}, 400);

    const res = await getAudienceReport(days as AudiencePeriod);
    if ("error" in res) return json({error: res.error}, 403);
    const r = res.report;
    const top = <T, >(list: T[]) => list.slice(0, MAX_ROWS);

    return json({
        from: r.from,
        to: r.to,
        totals: {
            // With counter.dev's visits on the days before our own count, as on the website
            visits: r.totals.visits + r.imported.visits,
            imported: r.imported.visits,
            pageViews: r.totals.pageViews,
            pagesPerVisit: r.totals.pagesPerVisit,
            bounceRate: r.totals.bounceRate,
            avgVisitSeconds: r.totals.avgVisitSeconds,
        },
        previous: {visits: r.previous.visits + r.imported.previous, pageViews: r.previous.pageViews},
        days: r.days.map(d => ({day: d.day, visits: d.visits + d.imported, pageViews: d.pageViews})),
        years: r.years,
        hours: r.hours,
        sources: r.sources.map(s => ({label: sourceName(s.source), count: s.count})),
        referrers: top(r.referrers).map(x => ({
            label: x.host.startsWith("android-app:") ? `Application Android (${x.host.slice(12)})` : x.host,
            count: x.count,
            detail: SOURCE_LABELS[x.source as Source],
        })),
        campaigns: top(r.campaigns).map(c => ({
            label: c.campaign ?? "Sans nom de campagne",
            count: c.count,
            detail: [c.source, c.medium].filter(Boolean).join(" · ") || undefined,
        })),
        pages: top(r.pages).map(p => ({
            label: pageName(p.path),
            count: p.views,
            detail: `${p.visits} visites · ${p.entries} entrées · ${p.exits} sorties · ${duration(p.avgSeconds)} en moyenne`,
        })),
        entryPages: top(r.entryPages).map(e => ({label: pageName(e.key), count: e.count})),
        journeys: top(r.journeys).map(j => ({label: j.pages.map(pageName).join(" → "), count: j.count})),
        devices: r.devices.map(d => ({label: DEVICE_LABELS[d.device] ?? d.device, count: d.count})),
        browsers: top(r.browsers).map(b => ({label: b.key || "Autre", count: b.count})),
        os: top(r.os).map(o => ({label: o.key || "Autre", count: o.count})),
        regions: top(r.regions).map(x => ({label: regionLabel(x.key || null), count: x.count})),
        languages: top(r.languages).map(l => ({label: languageLabel(l.key || null), count: l.count})),
    });
}
