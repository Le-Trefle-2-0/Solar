import {prisma} from '../prisma.js';

/**
 * Lateness on a permanence (#40): a volunteer registered on it who has not joined it (« Rejoindre
 * la permanence ») 10 minutes after it started. Checked every minute; a permanence is looked at
 * from its 10th minute for a few hours, so a restart of the API misses none. Joining later keeps
 * the lateness and notes the arrival (routes/v1/presence.ts). Kept 12 months (lib/retention.ts).
 */

export const LATE_AFTER_MINUTES = 10;
/** A permanence is still checked this long after its start (the API was down at its 10th minute) */
const CATCH_UP_HOURS = 6;
const CHECK_MS = 60_000;
export const LATENESS_KEPT_MONTHS = 12;

export interface LatenessInput {
    start: Date;
    /** Confirmed registrations: who, and when they registered */
    registrations: {userId: string; registeredAt: Date}[];
    /** Every arrival on this permanence (several per person if they left and came back) */
    presences: {userId: string; joinedAt: Date}[];
}

/**
 * Those late, with when they arrived after all (null: not yet). Registered once the 10 minutes
 * were over (a reinforcement during the permanence): not late.
 */
export function latecomers({start, registrations, presences}: LatenessInput): {userId: string; arrivedAt: Date | null}[] {
    const deadline = start.getTime() + LATE_AFTER_MINUTES * 60_000;
    const firstArrival = new Map<string, number>();
    for (const p of presences) {
        const t = p.joinedAt.getTime();
        if (!firstArrival.has(p.userId) || t < firstArrival.get(p.userId)!) firstArrival.set(p.userId, t);
    }
    const late = new Map<string, Date | null>();
    for (const r of registrations) {
        if (r.registeredAt.getTime() > deadline || late.has(r.userId)) continue;
        const arrived = firstArrival.get(r.userId);
        if (arrived !== undefined && arrived <= deadline) continue;
        late.set(r.userId, arrived === undefined ? null : new Date(arrived));
    }
    return [...late].map(([userId, arrivedAt]) => ({userId, arrivedAt}));
}

/** Records the lateness of the permanences whose first 10 minutes are over. Returns how many. */
export async function recordLateness(now = new Date()): Promise<number> {
    const deadline = new Date(now.getTime() - LATE_AFTER_MINUTES * 60_000);
    const events = await prisma.event.findMany({
        where: {cancelledAt: null, start: {lte: deadline, gt: new Date(now.getTime() - CATCH_UP_HOURS * 3600_000)}},
        select: {id: true, start: true},
    });
    let recorded = 0;
    for (const event of events) {
        const [registrations, presences] = await Promise.all([
            prisma.eventRegistration.findMany({
                where: {status: 'confirmed', roleSlot: {eventId: event.id}},
                select: {userId: true, registeredAt: true},
            }),
            prisma.permanencePresence.findMany({where: {eventId: event.id}, select: {userId: true, joinedAt: true}}),
        ]);
        const late = latecomers({start: event.start, registrations, presences});
        if (!late.length) continue;
        const {count} = await prisma.permanenceLateness.createMany({
            data: late.map(l => ({eventId: event.id, userId: l.userId, arrivedAt: l.arrivedAt})),
            // Already recorded on an earlier run
            skipDuplicates: true,
        });
        recorded += count;
    }
    return recorded;
}

/** A volunteer late on this permanence joins it: their arrival is noted on the lateness */
export async function noteArrival(eventId: string, userId: string, at = new Date()): Promise<void> {
    await prisma.permanenceLateness.updateMany({where: {eventId, userId, arrivedAt: null}, data: {arrivedAt: at}});
}

export async function purgeLateness(now = new Date()): Promise<number> {
    const before = new Date(now);
    before.setMonth(before.getMonth() - LATENESS_KEPT_MONTHS);
    return (await prisma.permanenceLateness.deleteMany({where: {recordedAt: {lt: before}}})).count;
}

export function startLatenessCheck() {
    const run = () => recordLateness()
        .then(n => {
            if (n) console.log(`[lateness] ${n} volunteer(s) late on a permanence`);
        })
        .catch(e => console.warn('[lateness]', e));
    void run();
    return setInterval(run, CHECK_MS);
}
