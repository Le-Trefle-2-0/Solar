/**
 * Digital well-being: when Solar leaves a member alone. Pure functions, mirrored in
 * apps/api/src/lib/quietTime.ts (its quietTime.test.ts checks that both answer the same).
 *
 * - « Ne pas déranger » chosen by hand (the account card): nothing addressed to them rings.
 * - Quiet hours (22 h – 8 h by default) and days off: Ne pas déranger turns on by itself, unless
 *   one of their permanences is in progress (they chose to be there).
 * - « Notifications seulement pendant mes permanences » (on by default): outside them, mentions
 *   and direct messages arrive silently and stay unread.
 *
 * Écoutes always ring: they only happen during permanences.
 */

export const QUIET_TIME_ZONE = 'Europe/Paris';

/** Quiet hours are set by quarter of an hour. */
export const QUIET_STEP_MINUTES = 15;

export interface QuietPreferences {
    onDutyOnly: boolean;
    quietHours: boolean;
    /** Minutes after midnight, Paris time */
    quietStart: number;
    quietEnd: number;
    /** ISO weekdays: 1 Monday … 7 Sunday */
    daysOff: number[];
}

export const DEFAULT_QUIET: QuietPreferences = {
    onDutyOnly: true,
    quietHours: true,
    quietStart: 22 * 60,
    quietEnd: 8 * 60,
    daysOff: [],
};

/**
 * Why a member is left alone now:
 * - dnd: Ne pas déranger chosen by hand;
 * - quietHours / dayOff: their schedule (shown to others as Ne pas déranger);
 * - offDuty: outside their permanences (private: others are never told).
 */
export type QuietReason = 'dnd' | 'quietHours' | 'dayOff' | 'offDuty';

/**
 * What a notice is, for what silences it:
 * - addressed: a mention, a direct message, a call (every reason);
 * - planning: reinforcement calls, missing volunteers, transmissions to write (not offDuty: they
 *   exist for outside permanences);
 * - reminder: a permanence about to start (Ne pas déranger chosen by hand only).
 */
export type NoticeKind = 'addressed' | 'planning' | 'reminder';

export function silences(reason: QuietReason | null, kind: NoticeKind): boolean {
    if (!reason) return false;
    if (kind === 'addressed') return true;
    if (kind === 'planning') return reason !== 'offDuty';
    return reason === 'dnd';
}

/** "1,3,7" → [1, 3, 7]: only valid weekdays, once each, in order. */
export function parseDaysOff(value: string | null | undefined): number[] {
    if (!value) return [];
    const days = value.split(',').map(d => Number(d.trim())).filter(d => Number.isInteger(d) && d >= 1 && d <= 7);
    return [...new Set(days)].sort((a, b) => a - b);
}

export const formatDaysOff = (days: number[]) => parseDaysOff(days.join(',')).join(',');

const clockFormat = new Intl.DateTimeFormat('en-GB', {
    timeZone: QUIET_TIME_ZONE, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const WEEKDAYS: Record<string, number> = {Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7};

/** The weekday (1 Monday … 7 Sunday) and minutes after midnight in Paris at `now`. */
export function parisClock(now: number): {weekday: number; minutes: number} {
    const parts = clockFormat.formatToParts(new Date(now));
    const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
    return {weekday: WEEKDAYS[get('weekday')] ?? 1, minutes: Number(get('hour')) * 60 + Number(get('minute'))};
}

/** Whether `minutes` falls in [start, end), the range going past midnight when end < start. */
export function inRange(start: number, end: number, minutes: number): boolean {
    if (start === end) return false;
    return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

/** The member's schedule alone: a day off, or quiet hours. */
export function scheduledQuiet(prefs: QuietPreferences, now: number): 'dayOff' | 'quietHours' | null {
    const {weekday, minutes} = parisClock(now);
    if (prefs.daysOff.includes(weekday)) return 'dayOff';
    if (prefs.quietHours && inRange(prefs.quietStart, prefs.quietEnd, minutes)) return 'quietHours';
    return null;
}

export interface QuietInput {
    prefs: QuietPreferences;
    /** Ne pas déranger chosen by hand and still in force */
    manualDnd: boolean;
    /** One of their permanences is in progress (or about to start) */
    onDuty: boolean;
    now: number;
}

export function quietReason({prefs, manualDnd, onDuty, now}: QuietInput): QuietReason | null {
    if (manualDnd) return 'dnd';
    if (onDuty) return null;
    const scheduled = scheduledQuiet(prefs, now);
    if (scheduled) return scheduled;
    return prefs.onDutyOnly ? 'offDuty' : null;
}

/** When the schedule's quiet ends (the next quarter of an hour out of it), within 8 days; null if not quiet. */
export function scheduledQuietUntil(prefs: QuietPreferences, now: number): number | null {
    if (!scheduledQuiet(prefs, now)) return null;
    const step = QUIET_STEP_MINUTES * 60_000;
    let t = Math.floor(now / step) * step + step;
    for (const limit = now + 8 * 24 * 3600_000; t < limit; t += step) {
        if (!scheduledQuiet(prefs, t)) return t;
    }
    return t;
}

/** A permanence counts from this long before its start (when volunteers arrive). */
export const ON_DUTY_EARLY_MS = 30 * 60_000;

/** Whether one of these permanences is in progress, or starts within ON_DUTY_EARLY_MS. */
export function onDutyAt(permanences: Array<{start: Date | string; end: Date | string}>, now: number): boolean {
    return permanences.some(p => new Date(p.start).getTime() - ON_DUTY_EARLY_MS <= now && now < new Date(p.end).getTime());
}

/** Stored row (or none) → preferences. */
export function quietPreferencesOf(row: Partial<{onDutyOnly: boolean; quietHours: boolean; quietStart: number; quietEnd: number; daysOff: string}> | null | undefined): QuietPreferences {
    return {
        onDutyOnly: row?.onDutyOnly ?? DEFAULT_QUIET.onDutyOnly,
        quietHours: row?.quietHours ?? DEFAULT_QUIET.quietHours,
        quietStart: row?.quietStart ?? DEFAULT_QUIET.quietStart,
        quietEnd: row?.quietEnd ?? DEFAULT_QUIET.quietEnd,
        daysOff: parseDaysOff(row?.daysOff),
    };
}
