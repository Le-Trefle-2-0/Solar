/**
 * The kind private reminder (digital well-being): a member who came to Solar every day for two
 * weeks is invited to rest, at most once every 30 days. Only the dates they came are kept (30 days),
 * only for this; the message is theirs alone, nobody else ever sees it nor any of these dates.
 */

export const STREAK_DAYS = 14;
export const REMINDER_EVERY_DAYS = 30;
export const ACTIVE_DAYS_KEPT = 30;

export const REST_MESSAGE = "Tu as été actif·ve tous les jours ces deux dernières semaines. Pense à te reposer, l'équipe est là.";

const dayFormat = new Intl.DateTimeFormat("en-CA", {timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit"});

/** "2026-12-06": the day in Paris at `now` */
export const parisDay = (now: number) => dayFormat.format(new Date(now));

/** The `count` days ending with `day`, latest first ("YYYY-MM-DD") */
export function daysUpTo(day: string, count: number): string[] {
    const t = Date.parse(`${day}T12:00:00Z`);
    return Array.from({length: count}, (_, i) => new Date(t - i * 24 * 3600_000).toISOString().slice(0, 10));
}

/** Whether the reminder is due: on, every one of the last 14 days active, none shown in 30 days. */
export function restReminderDue({enabled, activeDays, today, lastShownAt, now}: {
    enabled: boolean;
    activeDays: Iterable<string>;
    today: string;
    lastShownAt: number | null;
    now: number;
}): boolean {
    if (!enabled) return false;
    if (lastShownAt !== null && now - lastShownAt < REMINDER_EVERY_DAYS * 24 * 3600_000) return false;
    const active = new Set(activeDays);
    return daysUpTo(today, STREAK_DAYS).every(d => active.has(d));
}
