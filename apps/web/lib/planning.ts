import {addDays, format, setHours, setMinutes, setSeconds, startOfWeek} from "date-fns";
import {fr} from "date-fns/locale/fr";
import type {EventData, EventRoleSlot} from "@/lib/interface";

/**
 * Planning helpers for the interface. The API applies the same rules to every action
 * (apps/api/src/lib/planningRules.ts); these only decide which controls to show.
 */

export type SlotPart = 'first' | 'second';

/** Hours covered by a part: the first half or the second half of the permanence. */
export function partHours(start: Date, end: Date, part: SlotPart): string {
    const middle = new Date(start.getTime() + (end.getTime() - start.getTime()) / 2);
    const [from, to] = part === 'first' ? [start, middle] : [middle, end];
    return `${format(from, "HH'h'mm")}-${format(to, "HH'h'mm")}`;
}

/** register_other_user / unregister_other_user only on slots of a role you hold; _all on any slot. */
export function canActOnOthers(can: (permission: string) => boolean, myRoles: string[], slotRole: string,
                               action: 'register' | 'unregister'): boolean {
    return can(`permanence.${action}_other_all`) || (can(`permanence.${action}_other_user`) && myRoles.includes(slotRole));
}

export const splitRoles = (roles: string | null | undefined) =>
    (roles || '').split(',').map(r => r.trim()).filter(Boolean);

/** Monday 00:00 of the week holding `date`, and the next Monday. */
export function weekRange(date: Date): { start: Date; end: Date } {
    const start = startOfWeek(date, {weekStartsOn: 1});
    return {start, end: addDays(start, 7)};
}

/**
 * When registering stops being free for the week starting `weekStart`: Monday 12:00. The API
 * gives each permanence's own deadline (Paris time); this is only for the week's banner.
 */
export const weekDeadline = (weekStart: Date) => setSeconds(setMinutes(setHours(weekStart, 12), 0), 0);

/** The deadline the API gave for a permanence, or Monday 12:00 of its week for older responses. */
export const eventDeadline = (event: EventData) => event.registrationDeadline
    ? new Date(event.registrationDeadline)
    : weekDeadline(startOfWeek(new Date(event.start), {weekStartsOn: 1}));

/** "Semaine du 7 au 13 décembre" */
export function weekLabel(weekStart: Date): string {
    const end = addDays(weekStart, 6);
    const sameMonth = weekStart.getMonth() === end.getMonth();
    return `Semaine du ${format(weekStart, sameMonth ? 'd' : 'd MMMM', {locale: fr})} au ${format(end, 'd MMMM', {locale: fr})}`;
}

/** Slot names were once role ids: show the display name. */
const ROLE_DISPLAY_NAMES: Record<string, string> = {
    manager: "Référent Bénévoles Écoutants",
    volunteer: "Bénévole Écoutant",
};
export const roleLabel = (role: string) => ROLE_DISPLAY_NAMES[role] ?? role;

/** The hours a slot covers: its own, the half of an older slot, or the whole permanence. */
export function slotHours(slot: Pick<EventRoleSlot, 'part' | 'startsAt' | 'endsAt'>, start: Date, end: Date): { from: Date; to: Date } {
    if (slot.startsAt && slot.endsAt) return {from: new Date(slot.startsAt), to: new Date(slot.endsAt)};
    if (slot.part) {
        const middle = new Date(start.getTime() + (end.getTime() - start.getTime()) / 2);
        return slot.part === 'first' ? {from: start, to: middle} : {from: middle, to: end};
    }
    return {from: start, to: end};
}

/** "Bénévole Écoutant · 20h00-21h30", or the role alone for the whole permanence. */
export function slotLabel(slot: Pick<EventRoleSlot, 'role' | 'part' | 'startsAt' | 'endsAt'>, start: Date, end: Date): string {
    const {from, to} = slotHours(slot, start, end);
    if (from.getTime() === start.getTime() && to.getTime() === end.getTime()) return roleLabel(slot.role);
    return `${roleLabel(slot.role)} · ${format(from, "HH'h'mm")}-${format(to, "HH'h'mm")}`;
}

/**
 * The instant of a "HH:mm" time inside a permanence starting on `date` at `startTime`: a time
 * before the start belongs to the next day (permanences that end after midnight).
 */
export function timeInPermanence(date: string, startTime: string, time: string): Date {
    const at = new Date(`${date}T${time}`);
    return time < startTime ? addDays(at, 1) : at;
}

/** A slot row of the create and edit forms: its hours as "HH:mm". */
export type SlotDraft = {
    id?: string;
    role: string;
    goalCount: number;
    from: string;
    to: string;
    /** Confirmed and pending registrations: such a slot keeps its role. */
    taken: number;
};

/**
 * The slots to send for a permanence on `date` from `startTime` to `endTime`: hours inside the
 * permanence (none for the whole of it), or the first problem found.
 */
export function slotsPayload(drafts: SlotDraft[], date: string, startTime: string, endTime: string):
    { error: string } | { slots: { id?: string; role: string; goalCount: number; startsAt: string | null; endsAt: string | null }[] } {
    const start = new Date(`${date}T${startTime}`);
    const end = timeInPermanence(date, startTime, endTime);
    const effectiveEnd = end <= start ? addDays(end, 1) : end;
    const slots = [];
    for (const d of drafts) {
        if (!d.role) return {error: "Choisissez le rôle de chaque créneau."};
        if (!d.from || !d.to) return {error: `Indiquez les horaires du créneau « ${roleLabel(d.role)} ».`};
        const from = timeInPermanence(date, startTime, d.from);
        let to = timeInPermanence(date, startTime, d.to);
        // Ending at the permanence's end time (e.g. 01:00 the next day)
        if (d.to === endTime) to = effectiveEnd;
        if (from >= to) return {error: `Le créneau « ${roleLabel(d.role)} » doit commencer avant de finir.`};
        if (from < start || to > effectiveEnd) {
            return {error: `Le créneau « ${roleLabel(d.role)} » doit tenir dans la permanence (${startTime}-${endTime}).`};
        }
        const whole = from.getTime() === start.getTime() && to.getTime() === effectiveEnd.getTime();
        slots.push({
            ...(d.id ? {id: d.id} : {}),
            role: d.role,
            goalCount: Math.max(1, d.goalCount || 1),
            startsAt: whole ? null : from.toISOString(),
            endsAt: whole ? null : to.toISOString(),
        });
    }
    return {slots};
}

/** "HH:mm" of the middle of a permanence, for slots of older settings given as halves. */
export function middleTime(date: string, startTime: string, endTime: string): string {
    const start = new Date(`${date}T${startTime}`);
    let end = timeInPermanence(date, startTime, endTime);
    if (end <= start) end = addDays(end, 1);
    return format(new Date(start.getTime() + (end.getTime() - start.getTime()) / 2), 'HH:mm');
}

export type Staffing = { tone: 'full' | 'partial' | 'empty'; label: string };

/**
 * How staffed a permanence is against its target. A slot's number is a target, not a limit: below
 * it the permanence may be cancelled, above it everyone is welcome (and still counts as reached).
 */
export function staffing(event: EventData): Staffing {
    const slots = event.roleSlots ?? [];
    if (!slots.length) return {tone: 'empty', label: 'aucun créneau'};
    const missing = slots.reduce((n, s) => n + Math.max(0, s.goalCount - s.registrationsCount), 0);
    if (missing === 0) return {tone: 'full', label: 'objectif atteint'};
    const people = `il manque ${missing} personne${missing > 1 ? 's' : ''}`;
    if (slots.some(s => s.registrationsCount === 0)) return {tone: 'empty', label: `${people}, un créneau vide`};
    return {tone: 'partial', label: people};
}

/** What the planning's colours and numbers mean, said once to everyone. */
export const TARGET_EXPLANATION = "Le nombre de bénévoles d'un créneau est un objectif : en dessous, la permanence risque d'être annulée ; au-delà, vous êtes toujours les bienvenu·e·s.";

export const STAFFING_DOT: Record<Staffing['tone'], string> = {
    full: 'bg-green-600',
    partial: 'bg-orange-500',
    empty: 'bg-red-600',
};

const PARIS ='Europe/Paris';
const PARIS_WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Wall-clock parts of `date` in Paris. */
function parisParts(date: Date) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: PARIS, hourCycle: 'h23', weekday: 'short',
        year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    }).formatToParts(date);
    const get = (type: string) => parts.find(p => p.type === type)!.value;
    return {
        year: Number(get('year')), month: Number(get('month')), day: Number(get('day')),
        hour: Number(get('hour')), minute: Number(get('minute')), second: Number(get('second')),
        weekday: get('weekday'),
    };
}

/**
 * When registering for a permanence stops being free: Monday 12:00, Paris time, of its week,
 * whatever the server's time zone. Same rule as the API's registrationDeadline (planningRules.ts),
 * for pages read on the server that have no API response to take it from (the home).
 */
export function parisRegistrationDeadline(eventStart: Date): Date {
    const p = parisParts(eventStart);
    const monday = new Date(Date.UTC(p.year, p.month - 1, p.day - PARIS_WEEKDAYS.indexOf(p.weekday), 12, 0));
    const wanted = monday.getTime();
    const offsetAt = (ts: number) => {
        const q = parisParts(new Date(ts));
        return Date.UTC(q.year, q.month - 1, q.day, q.hour, q.minute, q.second) - ts;
    };
    let ts = wanted - offsetAt(wanted);
    ts = wanted - offsetAt(ts); // settles around daylight saving time changes
    return new Date(ts);
}

/** Monday first, as the planning shows the week: getDay() of each, and its initial. */
export const WEEKDAYS = [
    {day: 1, short: 'L', name: 'lundi'},
    {day: 2, short: 'M', name: 'mardi'},
    {day: 3, short: 'M', name: 'mercredi'},
    {day: 4, short: 'J', name: 'jeudi'},
    {day: 5, short: 'V', name: 'vendredi'},
    {day: 6, short: 'S', name: 'samedi'},
    {day: 0, short: 'D', name: 'dimanche'},
] as const;

/**
 * The days of a series (#328): from `first` to `until` (both "yyyy-MM-dd", inclusive), only on
 * the weekdays chosen (getDay() numbers). A single permanence when `until` is null.
 */
export function seriesDays(first: string, until: string | null, weekdays: readonly number[]): string[] {
    if (!first) return [];
    if (until === null) return [first];
    const days: string[] = [];
    const chosen = new Set(weekdays);
    // Noon: a change of time zone offset never moves a day
    for (let d = new Date(`${first}T12:00`); format(d, 'yyyy-MM-dd') <= until; d = addDays(d, 1)) {
        if (chosen.has(d.getDay())) days.push(format(d, 'yyyy-MM-dd'));
    }
    return days;
}

/** A period of whole days, "yyyy-MM-dd" both included, as the API takes it: [from 00:00, the day after `to` 00:00). */
export function periodBounds(from: string, to: string): { from: Date; to: Date } | null {
    if (!from || !to || to < from) return null;
    return {from: new Date(`${from}T00:00`), to: addDays(new Date(`${to}T00:00`), 1)};
}

/** What deleting a period would do, in one sentence (#328). */
export function periodSummary({count, volunteers}: { count: number; volunteers: number }): string {
    if (count === 0) return "Aucune permanence sur cette période.";
    const permanences = `${count} permanence${count > 1 ? 's' : ''} ${count > 1 ? 'seront supprimées' : 'sera supprimée'}`;
    if (volunteers === 0) return `${permanences}. Aucun·e bénévole n'y est inscrit·e.`;
    return `${permanences}. ${volunteers > 1 ? `${volunteers} bénévoles inscrit·e·s seront prévenu·e·s` : '1 bénévole inscrit·e sera prévenu·e'}.`;
}
