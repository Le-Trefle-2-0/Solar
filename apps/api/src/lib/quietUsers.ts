import {prisma} from '../prisma.js';
import {ON_DUTY_EARLY_MS, onDutyAt, quietPreferencesOf, quietReason, type QuietReason} from './quietTime.js';

/**
 * Why each of these members is left alone at `now` (see quietTime.ts); those not quiet are absent
 * from the map. Their permanences: registered (confirmed) or joined and not left.
 */
export async function quietReasons(userIds: string[], now = Date.now()): Promise<Map<string, QuietReason>> {
    const ids = [...new Set(userIds)];
    const result = new Map<string, QuietReason>();
    if (!ids.length) return result;
    const at = new Date(now);
    const [users, prefs, registered, present] = await Promise.all([
        prisma.user.findMany({where: {id: {in: ids}}, select: {id: true, presence: true, presenceUntil: true}}),
        prisma.notificationPreference.findMany({
            where: {userId: {in: ids}},
            select: {userId: true, onDutyOnly: true, quietHours: true, quietStart: true, quietEnd: true, daysOff: true},
        }),
        prisma.eventRegistration.findMany({
            where: {
                userId: {in: ids}, status: 'confirmed',
                roleSlot: {event: {cancelledAt: null, start: {lte: new Date(now + ON_DUTY_EARLY_MS)}, end: {gt: at}}},
            },
            select: {userId: true, roleSlot: {select: {event: {select: {start: true, end: true}}}}},
        }),
        prisma.permanencePresence.findMany({
            where: {userId: {in: ids}, leftAt: null, event: {cancelledAt: null, start: {lte: new Date(now + ON_DUTY_EARLY_MS)}, end: {gt: at}}},
            select: {userId: true, event: {select: {start: true, end: true}}},
        }),
    ]);
    const prefsOf = new Map(prefs.map(p => [p.userId, p]));
    const dutyOf = new Map<string, Array<{start: Date; end: Date}>>();
    for (const r of registered) dutyOf.set(r.userId, [...(dutyOf.get(r.userId) ?? []), r.roleSlot.event]);
    for (const p of present) dutyOf.set(p.userId, [...(dutyOf.get(p.userId) ?? []), p.event]);
    for (const user of users) {
        const reason = quietReason({
            prefs: quietPreferencesOf(prefsOf.get(user.id)),
            manualDnd: user.presence === 'dnd' && !!user.presenceUntil && user.presenceUntil.getTime() > now,
            onDuty: onDutyAt(dutyOf.get(user.id) ?? [], now),
            now,
        });
        if (reason) result.set(user.id, reason);
    }
    return result;
}
