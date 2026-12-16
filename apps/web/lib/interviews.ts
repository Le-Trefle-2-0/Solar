/**
 * Interviews of a recruitment: its interviewers (by default its pôle's responsables) give the
 * times they are free, the person whose application is at an interview step books one from their
 * private link, of the recruitment's length, when enough of them are free together. Rules shared
 * by the pages and the actions.
 */

/** A slot is booked at least this long before it starts: the interviewer must be able to see it coming. */
export const BOOKING_NOTICE_MS = 12 * 3600_000;
/** The person may move or cancel their interview until this long before it. */
export const CHANGE_UNTIL_MS = 2 * 3600_000;
/** The call opens this long before the start, and stays open this long after the planned end. */
export const CALL_OPENS_BEFORE_MS = 15 * 60_000;
export const CALL_STAYS_AFTER_MS = 30 * 60_000;

export const DURATIONS = [20, 30, 45, 60, 90] as const;
export const DEFAULT_DURATION = 30;
export const isDuration = (d: unknown): d is number => (DURATIONS as readonly unknown[]).includes(d);

/** The person chooses among the times of the coming weeks only. */
export const BOOKING_HORIZON_MS = 45 * 24 * 3600_000;
/** An availability lasts at most a day, and is given at most this far ahead. */
export const MAX_AVAILABILITY_MS = 24 * 3600_000;
export const AVAILABILITY_HORIZON_MS = 120 * 24 * 3600_000;

type Range = {startsAt: Date | string; endsAt: Date | string};
const t = (d: Date | string) => new Date(d).getTime();

/**
 * Merges a new availability with those of the same person it touches or overlaps: one range
 * from the earliest start to the latest end. Returns it and the ids it replaces.
 */
export function mergeAvailability<T extends Range & {id: string}>(existing: readonly T[], added: Range): {startsAt: Date; endsAt: Date; replaces: string[]} {
    let start = t(added.startsAt), end = t(added.endsAt);
    const replaces: string[] = [];
    // Merging may widen the range: go round until nothing more touches it
    for (let changed = true; changed;) {
        changed = false;
        for (const r of existing) {
            if (replaces.includes(r.id) || t(r.startsAt) > end || t(r.endsAt) < start) continue;
            start = Math.min(start, t(r.startsAt));
            end = Math.max(end, t(r.endsAt));
            replaces.push(r.id);
            changed = true;
        }
    }
    return {startsAt: new Date(start), endsAt: new Date(end), replaces};
}

/** Who may hold a recruitment's interviews, and how many of them together. */
export type InterviewRule = {people: {userId: string; required: boolean}[]; min: number};

/** The rule as it applies: at least one person, and at least every required one. */
export function effectiveMin(rule: InterviewRule): number {
    return Math.max(1, rule.min, rule.people.filter(p => p.required).length);
}

/** Whether the people free at a time are enough: every required one, and the minimum in all. */
export function satisfies(rule: InterviewRule, free: readonly string[]): boolean {
    const known = free.filter(id => rule.people.some(p => p.userId === id));
    return rule.people.every(p => !p.required || known.includes(p.userId)) && known.length >= effectiveMin(rule);
}

type Booked = {userIds: readonly string[]; startsAt: Date | string; durationMin: number};

/**
 * The starts the person can choose: one interview after the other from the beginning of each
 * interviewer's availability (going on after each interview they already hold), kept when enough
 * of the recruitment's interviewers are free then (`rule`), at least 12 hours ahead and within the
 * booking horizon. Each start with who is free then.
 */
export function freeStarts(
    availability: readonly (Range & {userId: string})[],
    booked: readonly Booked[],
    rule: InterviewRule,
    durationMin: number,
    now = Date.now(),
): {startsAt: Date; free: string[]}[] {
    const step = durationMin * 60_000;
    const earliest = now + BOOKING_NOTICE_MS, latest = now + BOOKING_HORIZON_MS;
    const people = new Set(rule.people.map(p => p.userId));
    const ranges = availability.filter(r => people.has(r.userId));
    const theirs = (userId: string) => booked.filter(b => b.userIds.includes(userId));
    const isFree = (userId: string, start: number) => {
        const slot = {startsAt: new Date(start), durationMin};
        return ranges.some(r => r.userId === userId && t(r.startsAt) <= start && start + step <= t(r.endsAt))
            && !theirs(userId).some(b => overlaps(b, slot));
    };
    // The times anyone's own sequence offers
    const candidates = new Set<number>();
    for (const range of ranges) {
        const held = theirs(range.userId);
        for (let start = t(range.startsAt); start + step <= t(range.endsAt);) {
            const taken = held.filter(b => overlaps(b, {startsAt: new Date(start), durationMin}));
            // Taken: the next one starts when the interview held then ends
            if (taken.length) {
                start = Math.max(...taken.map(b => slotEnd(b).getTime()));
                continue;
            }
            if (start >= earliest && start <= latest) candidates.add(start);
            start += step;
        }
    }
    return [...candidates].sort((a, b) => a - b).flatMap(start => {
        const free = [...people].filter(id => isFree(id, start));
        return satisfies(rule, free) ? [{startsAt: new Date(start), free}] : [];
    });
}

/**
 * Who holds an interview at a time: every required interviewer, then among the others free then
 * those holding the fewest interviews that day (then overall), up to the minimum.
 */
export function pickParticipants(rule: InterviewRule, free: readonly string[], booked: readonly Pick<Booked, "userIds" | "startsAt">[], day: string): string[] | null {
    if (!satisfies(rule, free)) return null;
    const count = (id: string, sameDay: boolean) => booked.filter(b => b.userIds.includes(id) && (!sameDay || slotDay({startsAt: b.startsAt, durationMin: 0}) === day)).length;
    const required = rule.people.filter(p => p.required).map(p => p.userId);
    const optional = rule.people.filter(p => !p.required && free.includes(p.userId)).map(p => p.userId)
        .sort((a, b) => count(a, true) - count(b, true) || count(a, false) - count(b, false) || a.localeCompare(b));
    return [...required, ...optional.slice(0, Math.max(0, effectiveMin(rule) - required.length))];
}

/** Repeating an availability: at most this many times, and until at most this far. */
export const MAX_REPEATS = 120;

/**
 * The days ("yyyy-MM-dd") a repeated availability falls on: from `first`, on the chosen weekdays
 * (0 = Sunday … 6 = Saturday), until `until` included. Calendar days, so a change of time
 * (summer, winter) keeps the same hours.
 */
export function repeatDays(first: string, weekdays: readonly number[], until: string): string[] {
    const parse = (d: string) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
        return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
    };
    const from = parse(first), to = parse(until);
    if (Number.isNaN(from) || Number.isNaN(to) || to < from) return [];
    const days: string[] = [];
    for (let d = from; d <= to && days.length < MAX_REPEATS; d += 24 * 3600_000) {
        if (weekdays.includes(new Date(d).getUTCDay())) days.push(new Date(d).toISOString().slice(0, 10));
    }
    return days;
}

type Slot = {startsAt: Date | string; durationMin: number};
const start = (s: Slot) => new Date(s.startsAt).getTime();
export const slotEnd = (s: Slot) => new Date(start(s) + s.durationMin * 60_000);

/** Whether two slots overlap (the same interviewer cannot hold both). */
export function overlaps(a: Slot, b: Slot): boolean {
    return start(a) < slotEnd(b).getTime() && start(b) < slotEnd(a).getTime();
}


export const canChange = (slot: Slot, now = Date.now()) => start(slot) - now >= CHANGE_UNTIL_MS;

export const isCallOpen = (slot: Slot, now = Date.now()) =>
    now >= start(slot) - CALL_OPENS_BEFORE_MS && now <= slotEnd(slot).getTime() + CALL_STAYS_AFTER_MS;

const PARIS = "Europe/Paris";

/** How far Paris is ahead of UTC at this instant, in ms. */
function parisOffset(at: number): number {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
        timeZone: PARIS, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(new Date(at)).map(p => [p.type, p.value]));
    return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - Math.floor(at / 1000) * 1000;
}

/** A day ("yyyy-MM-dd") and time ("HH:mm") in Paris, as an instant, whatever the browser's time zone. */
export function parisTime(day: string, time: string): Date | null {
    const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day), t = /^(\d{2}):(\d{2})$/.exec(time);
    if (!d || !t) return null;
    const wall = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]);
    const first = wall - parisOffset(wall);
    return new Date(wall - parisOffset(first));
}

/** « jeudi 11 décembre, 18:00 – 18:45 », in the association's time zone. */
export function slotLabel(slot: Slot): string {
    const day = new Date(slot.startsAt).toLocaleDateString("fr-FR", {weekday: "long", day: "numeric", month: "long", timeZone: PARIS});
    const hour = (d: Date) => d.toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit", timeZone: PARIS});
    return `${day}, ${hour(new Date(slot.startsAt))} – ${hour(slotEnd(slot))}`;
}

/** The day a slot is on, for grouping (YYYY-MM-DD in Paris). */
export const slotDay = (slot: Slot) => new Date(slot.startsAt).toLocaleDateString("sv-SE", {timeZone: PARIS});

const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (t: string) => t.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/**
 * The calendar invitation of an interview (.ics, attached to the confirmation). Cancelling sends
 * the same UID with METHOD:CANCEL, which removes it from the calendar.
 */
export function interviewIcs(slot: Slot & {id: string}, title: string, description: string, url: string,
                             cancelled = false, now = new Date()): string {
    return [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Le Trefle 2.0//Solar//FR",
        `METHOD:${cancelled ? "CANCEL" : "PUBLISH"}`,
        "BEGIN:VEVENT",
        `UID:interview-${slot.id}@solar.letrefle.org`,
        `DTSTAMP:${icsDate(now)}`,
        `DTSTART:${icsDate(new Date(slot.startsAt))}`,
        `DTEND:${icsDate(slotEnd(slot))}`,
        `SUMMARY:${icsText(title)}`,
        `DESCRIPTION:${icsText(`${description}\n${url}`)}`,
        `URL:${url}`,
        `STATUS:${cancelled ? "CANCELLED" : "CONFIRMED"}`,
        "END:VEVENT",
        "END:VCALENDAR",
        "",
    ].join("\r\n");
}
