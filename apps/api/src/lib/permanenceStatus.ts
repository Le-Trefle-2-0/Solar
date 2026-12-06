import {prisma} from '../prisma.js';

/**
 * Whether the listening service is open: new écoutes can only be opened (website or Discord) while
 * a permanence (planning event) is running, and its managers have not paused reception (the team
 * is overwhelmed), and its last minutes have not come: new écoutes stop a set time before its end
 * (15 minutes by default), so one arriving at the last minute still has time. Écoutes already open
 * can always be continued.
 */

export type PermanenceWindow = {id?: string; start: Date; end: Date; plannedEnd?: Date | null};
/**
 * `closesAt`: when new écoutes stop (the cutoff before the end). `paused`: the running permanence
 * takes no new écoute for now. `closedEarly`: its managers closed the last one before its planned
 * end, which has not come yet. `cutOff`: the running permanence is in its last minutes (`at`: since
 * when, `end`: its end).
 */
export type PermanenceStatus =
    | {open: true; closesAt: string}
    | {
        open: false; nextOpening: {start: string; end: string} | null;
        paused?: true; closedEarly?: true; cutOff?: {at: string; end: string};
    };

/** Settings key: the id of the permanence whose reception is paused. Another permanence is not. */
export const RECEPTION_PAUSED_KEY = 'reception_paused';

/** Settings key: minutes before a permanence's end when new écoutes stop (0: until the end). */
export const RECEPTION_CUTOFF_KEY = 'reception_cutoff_minutes';
export const DEFAULT_RECEPTION_CUTOFF = 15;
export const MAX_RECEPTION_CUTOFF = 120;

/** The stored value, the default when unset or unreadable. */
export function parseReceptionCutoff(value: string | null | undefined): number {
    if (value === null || value === undefined || value.trim() === '') return DEFAULT_RECEPTION_CUTOFF;
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 && n <= MAX_RECEPTION_CUTOFF ? n : DEFAULT_RECEPTION_CUTOFF;
}

export const isValidReceptionCutoff = (value: unknown) =>
    typeof value === 'string' && /^\d{1,3}$/.test(value) && Number(value) <= MAX_RECEPTION_CUTOFF;

/** When new écoutes stop in a permanence ending at `end`. */
export const cutoffTime = (end: Date, minutes: number) => new Date(end.getTime() - minutes * 60_000);

export async function receptionCutoffMinutes(): Promise<number> {
    return parseReceptionCutoff((await prisma.settings.findUnique({where: {key: RECEPTION_CUTOFF_KEY}}))?.value);
}

/** The permanence running now (the one ending last if several), or null. */
export function runningPermanence<E extends PermanenceWindow>(events: E[], now: Date): E | null {
    const t = now.getTime();
    return events
        .filter(e => e.start.getTime() <= t && e.end.getTime() > t)
        .sort((a, b) => b.end.getTime() - a.end.getTime())[0] ?? null;
}

export function computePermanenceStatus(
    events: PermanenceWindow[], now: Date, pausedEventId: string | null = null, cutoffMinutes = 0,
): PermanenceStatus {
    const t = now.getTime();
    const running = runningPermanence(events, now);
    const next = events
        .filter(e => e.start.getTime() > t)
        .sort((a, b) => a.start.getTime() - b.start.getTime())[0];
    const nextOpening = next ? {start: next.start.toISOString(), end: next.end.toISOString()} : null;
    const cutoff = running ? cutoffTime(running.end, cutoffMinutes) : null;
    if (running && cutoff && t >= cutoff.getTime()) {
        return {open: false, nextOpening, cutOff: {at: cutoff.toISOString(), end: running.end.toISOString()}};
    }
    if (running && pausedEventId && running.id === pausedEventId) return {open: false, nextOpening: null, paused: true};
    if (running) return {open: true, closesAt: cutoff!.toISOString()};
    const closedEarly = events.some(e => e.plannedEnd && e.end.getTime() <= t && e.plannedEnd.getTime() > t);
    return closedEarly ? {open: false, nextOpening, closedEarly: true} : {open: false, nextOpening};
}

export async function pausedPermanenceId(): Promise<string | null> {
    const setting = await prisma.settings.findUnique({where: {key: RECEPTION_PAUSED_KEY}});
    return setting?.value || null;
}

export async function getPermanenceStatus(now = new Date()): Promise<PermanenceStatus> {
    const [events, paused, cutoff] = await Promise.all([
        prisma.event.findMany({
            // Closed early: until its planned end, said so on Discord
            where: {OR: [{end: {gt: now}}, {plannedEnd: {gt: now}}], cancelledAt: null},
            orderBy: {start: 'asc'},
            take: 20,
            select: {id: true, start: true, end: true, plannedEnd: true},
        }),
        pausedPermanenceId(),
        receptionCutoffMinutes(),
    ]);
    return computePermanenceStatus(events, now, paused, cutoff);
}
