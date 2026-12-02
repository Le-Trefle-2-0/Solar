/**
 * How the volunteers' engagement evolves, for the Statistiques page: counts and rates over time,
 * never anyone's own figures. Pure functions over plain rows (routes/v1/engagement.ts reads them),
 * so every rule is tested without a database.
 *
 * - Active: took an écoute, or was present at a permanence, during the period.
 * - Retention: of those active in the previous period, the share still active in this one.
 * - Fill rate: the volunteers registered for the period's permanences, out of the places offered.
 * - Concentration: the share of écoutes taken by the most active fifth of volunteers (a team that
 *   leans on a few people is fragile).
 * - Reinforcement: calls made, and arrivals at the permanence within 30 minutes of a call.
 */

export type Interval = 'day' | 'week' | 'month';

export type Period = {key: string; start: Date; end: Date};

const DAY_MS = 24 * 60 * 60 * 1000;
/** An arrival this soon after a call counts as answering it. */
export const REINFORCEMENT_ANSWER_MS = 30 * 60 * 1000;
/** No activity for this long: dormant. */
export const DORMANT_DAYS = 90;
export const RECENT_DAYS = 30;

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The periods covering [start, end], in local time, each from its first day (Monday for weeks). */
export function periodsOf(start: Date, end: Date, interval: Interval): Period[] {
    const cursor = new Date(start);
    cursor.setHours(0, 0, 0, 0);
    if (interval === 'month') cursor.setDate(1);
    else if (interval === 'week') {
        const day = cursor.getDay();
        cursor.setDate(cursor.getDate() - day + (day === 0 ? -6 : 1));
    }
    const periods: Period[] = [];
    while (cursor <= end) {
        const from = new Date(cursor);
        if (interval === 'month') cursor.setMonth(cursor.getMonth() + 1);
        else cursor.setDate(cursor.getDate() + (interval === 'week' ? 7 : 1));
        periods.push({key: dayKey(from), start: from, end: new Date(cursor.getTime() - 1)});
    }
    return periods;
}

/** The period a date falls in, or null outside them. */
function periodIndex(periods: Period[], at: Date): number {
    const t = at.getTime();
    // Periods are few (two years of days at most): a scan is plenty
    for (let i = 0; i < periods.length; i++) {
        if (t >= periods[i].start.getTime() && t <= periods[i].end.getTime()) return i;
    }
    return -1;
}

export type EngagementInput = {
    /** Écoutes taken in charge (assigned to a volunteer), by when they opened */
    tickets: {createdAt: Date; assignedUserId: string | null}[];
    presences: {userId: string; eventId: string; joinedAt: Date; leftAt: Date | null}[];
    /** The places of the permanences starting in the range */
    slots: {eventStart: Date; goal: number; filled: number}[];
    /** Registrations whose volunteer asked to withdraw, by when they asked */
    withdrawals: Date[];
    accountsCreated: Date[];
    accountsClosed: Date[];
    reinforcementCalls: {eventId: string; at: Date}[];
};

export type EngagementPoint = {
    date: string;
    /** Took at least one écoute */
    listeners: number;
    /** Present at least once at a permanence */
    present: number;
    /** Either */
    active: number;
    presenceHours: number;
    ecoutes: number;
    ecoutesPerListener: number | null;
    /** 0–1; null without a previous period or nobody active in it */
    retention: number | null;
    /** 0–1; null without places offered */
    fillRate: number | null;
    withdrawals: number;
    newAccounts: number;
    closedAccounts: number;
    reinforcementCalls: number;
    reinforcementAnswers: number;
};

export type EngagementSummary = {
    active: number;
    listeners: number;
    presenceHours: number;
    ecoutes: number;
    /** 0–1: the share of écoutes taken by the most active fifth of listeners; null without écoutes */
    topFifthShare: number | null;
    fillRate: number | null;
    withdrawals: number;
    newAccounts: number;
    closedAccounts: number;
    reinforcementCalls: number;
    reinforcementAnswers: number;
};

const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : null);
const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;

/** Hours present, a presence still open counting until `now` (or the end of the range). */
function presenceHours(p: {joinedAt: Date; leftAt: Date | null}, until: Date): number {
    const end = p.leftAt ?? until;
    return Math.max(0, end.getTime() - p.joinedAt.getTime()) / 3_600_000;
}

/** Arrivals at a permanence within REINFORCEMENT_ANSWER_MS of a call for it (each arrival counted once). */
function answersTo(calls: EngagementInput['reinforcementCalls'], presences: EngagementInput['presences']) {
    const answered = new Set<number>();
    const byCall = calls.map(call => {
        let n = 0;
        presences.forEach((p, i) => {
            if (answered.has(i) || p.eventId !== call.eventId) return;
            const delay = p.joinedAt.getTime() - call.at.getTime();
            if (delay >= 0 && delay <= REINFORCEMENT_ANSWER_MS) {
                answered.add(i);
                n++;
            }
        });
        return n;
    });
    return byCall;
}

/** The share of écoutes taken by the most active fifth of listeners (at least one person). */
export function topFifthShare(countsByVolunteer: number[]): number | null {
    const total = countsByVolunteer.reduce((a, b) => a + b, 0);
    if (!total) return null;
    const sorted = [...countsByVolunteer].sort((a, b) => b - a);
    const top = Math.max(1, Math.ceil(sorted.length / 5));
    return sorted.slice(0, top).reduce((a, b) => a + b, 0) / total;
}

export function engagementSeries(input: EngagementInput, periods: Period[], now: Date): {points: EngagementPoint[]; summary: EngagementSummary} {
    const rangeEnd = periods.length ? new Date(Math.min(periods[periods.length - 1].end.getTime(), now.getTime())) : now;
    const listeners = periods.map(() => new Set<string>());
    const present = periods.map(() => new Set<string>());
    const points: EngagementPoint[] = periods.map(p => ({
        date: p.key, listeners: 0, present: 0, active: 0, presenceHours: 0, ecoutes: 0, ecoutesPerListener: null,
        retention: null, fillRate: null, withdrawals: 0, newAccounts: 0, closedAccounts: 0,
        reinforcementCalls: 0, reinforcementAnswers: 0,
    }));
    const goals = periods.map(() => 0);
    const filled = periods.map(() => 0);
    const ecoutesByVolunteer = new Map<string, number>();

    for (const t of input.tickets) {
        const i = periodIndex(periods, t.createdAt);
        if (i < 0 || !t.assignedUserId) continue;
        points[i].ecoutes++;
        listeners[i].add(t.assignedUserId);
        ecoutesByVolunteer.set(t.assignedUserId, (ecoutesByVolunteer.get(t.assignedUserId) ?? 0) + 1);
    }
    for (const p of input.presences) {
        const i = periodIndex(periods, p.joinedAt);
        if (i < 0) continue;
        present[i].add(p.userId);
        points[i].presenceHours += presenceHours(p, rangeEnd);
    }
    for (const s of input.slots) {
        const i = periodIndex(periods, s.eventStart);
        if (i < 0) continue;
        goals[i] += s.goal;
        // Extra volunteers on a slot do not make up for an empty one
        filled[i] += Math.min(s.filled, s.goal);
    }
    const count = (dates: Date[], field: 'withdrawals' | 'newAccounts' | 'closedAccounts') => {
        for (const d of dates) {
            const i = periodIndex(periods, d);
            if (i >= 0) points[i][field]++;
        }
    };
    count(input.withdrawals, 'withdrawals');
    count(input.accountsCreated, 'newAccounts');
    count(input.accountsClosed, 'closedAccounts');

    const answers = answersTo(input.reinforcementCalls, input.presences);
    input.reinforcementCalls.forEach((call, k) => {
        const i = periodIndex(periods, call.at);
        if (i < 0) return;
        points[i].reinforcementCalls++;
        points[i].reinforcementAnswers += answers[k];
    });

    const active = periods.map((_, i) => new Set([...listeners[i], ...present[i]]));
    points.forEach((pt, i) => {
        pt.listeners = listeners[i].size;
        pt.present = present[i].size;
        pt.active = active[i].size;
        pt.presenceHours = round(pt.presenceHours, 1);
        pt.ecoutesPerListener = pt.listeners ? round(pt.ecoutes / pt.listeners, 1) : null;
        pt.fillRate = goals[i] ? round(filled[i] / goals[i]) : null;
        if (i > 0 && active[i - 1].size) {
            const kept = [...active[i - 1]].filter(id => active[i].has(id)).length;
            pt.retention = round(kept / active[i - 1].size);
        }
    });

    const allActive = new Set(active.flatMap(s => [...s]));
    const allListeners = new Set(listeners.flatMap(s => [...s]));
    const goal = goals.reduce((a, b) => a + b, 0);
    const share = topFifthShare([...ecoutesByVolunteer.values()]);
    const sum = (f: (p: EngagementPoint) => number) => points.reduce((a, p) => a + f(p), 0);
    const fill = ratio(filled.reduce((a, b) => a + b, 0), goal);
    return {
        points,
        summary: {
            active: allActive.size,
            listeners: allListeners.size,
            presenceHours: round(sum(p => p.presenceHours), 1),
            ecoutes: sum(p => p.ecoutes),
            topFifthShare: share === null ? null : round(share),
            fillRate: fill === null ? null : round(fill),
            withdrawals: sum(p => p.withdrawals),
            newAccounts: sum(p => p.newAccounts),
            closedAccounts: sum(p => p.closedAccounts),
            reinforcementCalls: sum(p => p.reinforcementCalls),
            reinforcementAnswers: sum(p => p.reinforcementAnswers),
        },
    };
}

export type SnapshotInput = {
    /** Accounts with access (a role, not closed or banned) */
    accounts: {id: string; createdAt: Date; lastLoginAt: Date | null}[];
    /** The latest écoute and presence of each volunteer, all time */
    lastEcoute: Map<string, Date>;
    lastPresence: Map<string, Date>;
};

export type EngagementSnapshot = {
    withAccess: number;
    /** An écoute or a presence in the last 30 days */
    active30: number;
    /** Signed in during the last 30 days */
    signedIn30: number;
    /** Account older than 90 days, with no écoute, presence or sign-in in 90 days */
    dormant90: number;
    /** Account older than 30 days, never took an écoute nor came to a permanence */
    neverActive: number;
};

/** Where the team stands today. */
export function engagementSnapshot({accounts, lastEcoute, lastPresence}: SnapshotInput, now: Date): EngagementSnapshot {
    const since = (days: number) => now.getTime() - days * DAY_MS;
    const after = (d: Date | null | undefined, days: number) => !!d && d.getTime() >= since(days);
    let active30 = 0, signedIn30 = 0, dormant90 = 0, neverActive = 0;
    for (const a of accounts) {
        const ecoute = lastEcoute.get(a.id);
        const presence = lastPresence.get(a.id);
        if (after(ecoute, RECENT_DAYS) || after(presence, RECENT_DAYS)) active30++;
        if (after(a.lastLoginAt, RECENT_DAYS)) signedIn30++;
        const old = (days: number) => a.createdAt.getTime() < since(days);
        if (old(DORMANT_DAYS) && !after(ecoute, DORMANT_DAYS) && !after(presence, DORMANT_DAYS) && !after(a.lastLoginAt, DORMANT_DAYS)) dormant90++;
        if (old(RECENT_DAYS) && !ecoute && !presence) neverActive++;
    }
    return {withAccess: accounts.length, active30, signedIn30, dormant90, neverActive};
}
