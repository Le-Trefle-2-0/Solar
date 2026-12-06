import {hasPermission} from './roleAssignment.js';

/**
 * Planning rules shared by the events routes (pure functions, tested on their own).
 *
 * Permissions on someone else's registration:
 * - `permanence.register_other_user` / `permanence.unregister_other_user`: for peers, that is
 *   on slots of a role the person acting holds themselves;
 * - `permanence.register_other_all` / `permanence.unregister_other_all`: on any slot.
 * The registered person must always hold the slot's role.
 */

export const PLANNING_TIME_ZONE = 'Europe/Paris';

export type PlanningActor = {id: string; roles: string[]; permissions: string[]};

export function canActOnOthers(actor: PlanningActor, slotRole: string, action: 'register' | 'unregister'): boolean {
    if (hasPermission(actor.permissions, `permanence.${action}_other_all`)) return true;
    return hasPermission(actor.permissions, `permanence.${action}_other_user`) && actor.roles.includes(slotRole);
}

/** Wall-clock parts of `date` in `timeZone`. */
function zonedParts(date: Date, timeZone: string) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone, hourCycle: 'h23', weekday: 'short',
        year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    }).formatToParts(date);
    const get = (type: string) => parts.find(p => p.type === type)!.value;
    return {
        year: Number(get('year')), month: Number(get('month')), day: Number(get('day')),
        hour: Number(get('hour')), minute: Number(get('minute')), second: Number(get('second')),
        weekday: get('weekday'),
    };
}

/** The instant at which the clocks of `timeZone` show this date and time. */
function zonedTimeToInstant(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
    const wanted = Date.UTC(year, month - 1, day, hour, minute);
    const offsetAt = (ts: number) => {
        const p = zonedParts(new Date(ts), timeZone);
        return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ts;
    };
    let ts = wanted - offsetAt(wanted);
    ts = wanted - offsetAt(ts); // settles around daylight saving time changes
    return new Date(ts);
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Registrations made after this become requests a manager approves, and volunteers can no longer
 * unregister themselves: Monday 12:00 (Paris time) of the week of the event, whatever the
 * server's time zone.
 */
export function registrationDeadline(eventStart: Date, timeZone = PLANNING_TIME_ZONE): Date {
    const p = zonedParts(eventStart, timeZone);
    const monday = new Date(Date.UTC(p.year, p.month - 1, p.day - WEEKDAYS.indexOf(p.weekday)));
    return zonedTimeToInstant(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate(), 12, 0, timeZone);
}

/** The week (Monday 0:00 to the next Monday 0:00, Paris time) of `date`. */
export function planningWeek(date: Date, timeZone = PLANNING_TIME_ZONE): {from: Date; to: Date} {
    const p = zonedParts(date, timeZone);
    const monday = new Date(Date.UTC(p.year, p.month - 1, p.day - WEEKDAYS.indexOf(p.weekday)));
    const next = new Date(monday.getTime() + 7 * 24 * 3600_000);
    return {
        from: zonedTimeToInstant(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate(), 0, 0, timeZone),
        to: zonedTimeToInstant(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, timeZone),
    };
}

/** The calendar month (Paris time) of `date`, `offset` months later (negative: earlier). */
export function planningMonth(date: Date, offset = 0, timeZone = PLANNING_TIME_ZONE): {from: Date; to: Date} {
    const p = zonedParts(date, timeZone);
    const first = new Date(Date.UTC(p.year, p.month - 1 + offset, 1));
    const next = new Date(Date.UTC(p.year, p.month + offset, 1));
    return {
        from: zonedTimeToInstant(first.getUTCFullYear(), first.getUTCMonth() + 1, 1, 0, 0, timeZone),
        to: zonedTimeToInstant(next.getUTCFullYear(), next.getUTCMonth() + 1, 1, 0, 0, timeZone),
    };
}

/** The setting: how many permanences a member may sign up for per week; 0 for no limit. */
export const WEEKLY_CAP_KEY = 'planning_weekly_cap';
export const MAX_WEEKLY_CAP = 14;

export function parseWeeklyCap(value: string | null | undefined): number {
    const n = Number(value);
    return Number.isInteger(n) && n > 0 && n <= MAX_WEEKLY_CAP ? n : 0;
}

/**
 * Digital well-being: signing up for one more permanence that week. Within the cap (or no cap): ok.
 * Over it, a volunteer signing themself up is refused; someone registering them (to fill a gap)
 * is warned first, and goes ahead once they confirm.
 */
export function capOutcome({cap, alreadyThatWeek, self, confirmed}: {cap: number; alreadyThatWeek: number; self: boolean; confirmed: boolean}):
    'ok' | 'refused' | 'confirm' {
    if (cap <= 0 || alreadyThatWeek < cap) return 'ok';
    if (self) return 'refused';
    return confirmed ? 'ok' : 'confirm';
}

/**
 * What "leave this slot" does for the person registered. Before the deadline, or for a request
 * not accepted yet, or for someone who manages the slot: they leave. After the deadline a
 * confirmed volunteer asks instead, and stays on the slot until a manager agrees.
 */
export function selfLeaveOutcome({status, withdrawalRequested, afterDeadline}: {
    status: string;
    withdrawalRequested: boolean;
    afterDeadline: boolean;
}): 'leave' | 'request' | {error: string} {
    // Managers too: leaving at the last minute always goes through someone else
    if (status === 'pending' || !afterDeadline) return 'leave';
    if (withdrawalRequested) return {error: 'Votre demande de désinscription attend déjà un·e référent·e.'};
    return 'request';
}

export type SlotHours = {startsAt: Date | null; endsAt: Date | null; part: 'first' | 'second' | null};

/**
 * A slot's hours inside its permanence. Explicit hours must fit in the permanence; a "part" (older
 * apps) becomes the matching half. The whole permanence is stored as no hours at all.
 */
export function resolveSlotHours(
    event: {start: Date; end: Date},
    slot: {startsAt?: Date | null; endsAt?: Date | null; part?: 'first' | 'second' | null},
    label = 'Un créneau',
): SlotHours | {error: string} {
    const middle = new Date(event.start.getTime() + Math.floor((event.end.getTime() - event.start.getTime()) / 2000) * 1000);
    let startsAt = slot.startsAt ?? null;
    let endsAt = slot.endsAt ?? null;
    let part = slot.part ?? null;
    if (!startsAt && !endsAt && part) {
        [startsAt, endsAt] = part === 'first' ? [event.start, middle] : [middle, event.end];
    } else {
        startsAt ??= event.start;
        endsAt ??= event.end;
        part = null;
    }
    if (startsAt >= endsAt) return {error: `${label} doit commencer avant de finir.`};
    if (startsAt < event.start || endsAt > event.end) return {error: `${label} doit tenir dans les horaires de la permanence.`};
    if (startsAt.getTime() === event.start.getTime() && endsAt.getTime() === event.end.getTime()) {
        return {startsAt: null, endsAt: null, part: null};
    }
    return {startsAt, endsAt, part};
}

export type SlotEdit = {
    id?: string;
    role: string;
    goalCount: number;
    part?: 'first' | 'second' | null;
    startsAt?: Date | null;
    endsAt?: Date | null;
};
export type ExistingSlot = {id: string; role: string; part: string | null; registrations: number};

/**
 * What an edit does to the slots of an event: slots sent with an id are updated, without one
 * are created, and slots left out are deleted along with their registrations. A slot that has
 * registrations keeps its role and part, so nobody ends up on a slot they could not take.
 */
export function planSlotChanges(existing: ExistingSlot[], wanted: SlotEdit[]):
    {error: string} | {create: SlotEdit[]; update: (SlotEdit & {id: string})[]; remove: string[]} {
    if (!wanted.length) return {error: 'Au moins un créneau est requis.'};
    const byId = new Map(existing.map(s => [s.id, s]));
    const create: SlotEdit[] = [];
    const update: (SlotEdit & {id: string})[] = [];
    const kept = new Set<string>();
    for (const slot of wanted) {
        if (!slot.id) {
            create.push(slot);
            continue;
        }
        const current = byId.get(slot.id);
        if (!current) return {error: "Un créneau modifié n'appartient pas à cette permanence."};
        if (kept.has(slot.id)) return {error: 'Un créneau apparaît deux fois.'};
        kept.add(slot.id);
        // Its hours may move (they must still fit in the permanence), its role may not
        if (current.registrations > 0 && current.role !== slot.role) {
            return {error: `Le créneau « ${current.role} » a des inscrits : son rôle ne peut plus changer.`};
        }
        update.push({...slot, id: slot.id});
    }
    return {create, update, remove: existing.filter(s => !kept.has(s.id)).map(s => s.id)};
}
