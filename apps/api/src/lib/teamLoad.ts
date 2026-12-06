import {planningMonth, planningWeek} from './planningRules.js';

/**
 * The team's load, for the heads of department (management.view_team_load): figures to spot
 * overload, never a name, never a ranking, never a figure about one person. Built from who is
 * signed up (confirmed) on which permanence, cancelled ones left out.
 */

/** More than this many permanences in a month: worth a word with the volunteer's referent */
export const OVERLOAD_PER_MONTH = 6;
/** This many permanences in one week or more: a heavy week */
export const HEAVY_WEEK = 3;
export const BUCKETS = [{label: '1 à 2', min: 1, max: 2}, {label: '3 à 4', min: 3, max: 4}, {label: '5 à 6', min: 5, max: 6}, {label: '7 et plus', min: 7, max: Infinity}];

export interface Shift {
    userId: string;
    eventId: string;
    start: Date;
}

/** Permanences per volunteer (each permanence once, whatever the slots) among these shifts. */
function perVolunteer(shifts: Shift[], from: Date, to: Date): number[] {
    const events = new Map<string, Set<string>>();
    for (const s of shifts) {
        if (s.start < from || s.start >= to) continue;
        events.set(s.userId, (events.get(s.userId) ?? new Set()).add(s.eventId));
    }
    return [...events.values()].map(e => e.size);
}

/** The share of permanences held by the busiest fifth of the volunteers (at least one). */
export function topFifthShare(counts: number[]): number | null {
    const total = counts.reduce((a, b) => a + b, 0);
    if (!total) return null;
    const top = [...counts].sort((a, b) => b - a).slice(0, Math.max(1, Math.floor(counts.length / 5)));
    return top.reduce((a, b) => a + b, 0) / total;
}

export interface TeamLoad {
    month: {
        from: string;
        volunteers: number;
        permanences: number;
        buckets: {label: string; volunteers: number}[];
        /** Over OVERLOAD_PER_MONTH */
        overloaded: number;
        topFifthShare: number | null;
    };
    weeks: {from: string; volunteers: number; heavy: number; overCap: number | null}[];
    trend: {from: string; volunteers: number; perVolunteer: number | null; overloaded: number}[];
    cap: number;
    thresholds: {month: number; week: number};
}

export function teamLoad(shifts: Shift[], now: Date, cap: number): TeamLoad {
    const month = planningMonth(now);
    const counts = perVolunteer(shifts, month.from, month.to);
    const weeks = [3, 2, 1, 0].map(back => {
        const week = planningWeek(new Date(now.getTime() - back * 7 * 24 * 3600_000));
        const c = perVolunteer(shifts, week.from, week.to);
        return {
            from: week.from.toISOString(),
            volunteers: c.length,
            heavy: c.filter(n => n >= HEAVY_WEEK).length,
            overCap: cap > 0 ? c.filter(n => n > cap).length : null,
        };
    });
    const trend = [-5, -4, -3, -2, -1, 0].map(offset => {
        const m = planningMonth(now, offset);
        const c = perVolunteer(shifts, m.from, m.to);
        const total = c.reduce((a, b) => a + b, 0);
        return {
            from: m.from.toISOString(),
            volunteers: c.length,
            perVolunteer: c.length ? Math.round((total / c.length) * 10) / 10 : null,
            overloaded: c.filter(n => n > OVERLOAD_PER_MONTH).length,
        };
    });
    return {
        month: {
            from: month.from.toISOString(),
            volunteers: counts.length,
            permanences: counts.reduce((a, b) => a + b, 0),
            buckets: BUCKETS.map(b => ({label: b.label, volunteers: counts.filter(n => n >= b.min && n <= b.max).length})),
            overloaded: counts.filter(n => n > OVERLOAD_PER_MONTH).length,
            topFifthShare: topFifthShare(counts),
        },
        weeks,
        trend,
        cap,
        thresholds: {month: OVERLOAD_PER_MONTH, week: HEAVY_WEEK},
    };
}
