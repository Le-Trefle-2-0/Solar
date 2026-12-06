import {prisma} from '../prisma.js';

/**
 * Whether the listening service is open: new écoutes can only be opened (website or Discord) while
 * a permanence (planning event) is running, and its managers have not paused reception (the team
 * is overwhelmed). Écoutes already open can always be continued.
 */

export type PermanenceWindow = {id?: string; start: Date; end: Date; plannedEnd?: Date | null};
/**
 * `paused`: the running permanence takes no new écoute for now. `closedEarly`: its managers closed
 * the last one before its planned end, which has not come yet.
 */
export type PermanenceStatus =
    | {open: true; closesAt: string}
    | {open: false; nextOpening: {start: string; end: string} | null; paused?: true; closedEarly?: true};

/** Settings key: the id of the permanence whose reception is paused. Another permanence is not. */
export const RECEPTION_PAUSED_KEY = 'reception_paused';

/** The permanence running now (the one ending last if several), or null. */
export function runningPermanence<E extends PermanenceWindow>(events: E[], now: Date): E | null {
    const t = now.getTime();
    return events
        .filter(e => e.start.getTime() <= t && e.end.getTime() > t)
        .sort((a, b) => b.end.getTime() - a.end.getTime())[0] ?? null;
}

export function computePermanenceStatus(events: PermanenceWindow[], now: Date, pausedEventId: string | null = null): PermanenceStatus {
    const t = now.getTime();
    const running = runningPermanence(events, now);
    if (running && pausedEventId && running.id === pausedEventId) return {open: false, nextOpening: null, paused: true};
    if (running) return {open: true, closesAt: running.end.toISOString()};
    const next = events
        .filter(e => e.start.getTime() > t)
        .sort((a, b) => a.start.getTime() - b.start.getTime())[0];
    const nextOpening = next ? {start: next.start.toISOString(), end: next.end.toISOString()} : null;
    const closedEarly = events.some(e => e.plannedEnd && e.end.getTime() <= t && e.plannedEnd.getTime() > t);
    return closedEarly ? {open: false, nextOpening, closedEarly: true} : {open: false, nextOpening};
}

export async function pausedPermanenceId(): Promise<string | null> {
    const setting = await prisma.settings.findUnique({where: {key: RECEPTION_PAUSED_KEY}});
    return setting?.value || null;
}

export async function getPermanenceStatus(now = new Date()): Promise<PermanenceStatus> {
    const [events, paused] = await Promise.all([
        prisma.event.findMany({
            // Closed early: until its planned end, said so on Discord
            where: {OR: [{end: {gt: now}}, {plannedEnd: {gt: now}}], cancelledAt: null},
            orderBy: {start: 'asc'},
            take: 20,
            select: {id: true, start: true, end: true, plannedEnd: true},
        }),
        pausedPermanenceId(),
    ]);
    return computePermanenceStatus(events, now, paused);
}
