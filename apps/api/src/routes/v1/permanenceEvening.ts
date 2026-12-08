import type {FastifyInstance} from 'fastify';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {getUserPermissions} from '../../lib/permissions.js';
import {activeManagerIds, canBeManager, referencePermanence} from '../../lib/activeManagers.js';
import {JOIN_EARLY_MINUTES} from '../../lib/presence.js';

/**
 * The evening of the permanence, for two widgets of Suivi de permanence: what happened so far
 * (« Chronologie »: arrivals and departures, the referents, écoutes opened, answered, ended and
 * their transmissions) and who comes when (« Planning de la soirée »: the planning's slots, who is
 * there, expected or gone). For the active managers only, like the board (#334).
 *
 * With it, the evening in figures (« Bilan de la soirée »), counted on everything since the start,
 * not only on the timeline's newest events.
 *
 * Nothing is stored for it: it is read from the permanence's own records. When an écoute ended and
 * when its transmission was written are the écoute's last change (`updatedAt`), close enough for a
 * glance; « prise en charge » is the first message of the team in it.
 */

/** The newest events shown, at most. */
export const TIMELINE_LIMIT = 80;

export type EveningPermanence = {id: string; start: Date; end: Date};
export type EveningPresence = {userId: string; name: string; joinedAt: Date; leftAt: Date | null};
export type EveningManager = {userId: string; name: string; since: Date; until: Date | null};
export type EveningTicket = {id: number; createdAt: Date; updatedAt: Date; statusName: string; volunteerName: string | null};
export type EveningAnswer = {ticketId: number; at: Date; name: string};
export type EveningSlot = {role: string; startsAt: Date | null; endsAt: Date | null; registrations: {userId: string; name: string}[]};

export type TimelineKind = 'arrived' | 'left' | 'manager' | 'manager_end' | 'opened' | 'answered' | 'ended' | 'transmitted';
export type TimelineItem = {at: string; kind: TimelineKind; name: string | null; reference: string | null};
export type ScheduleItem = {userId: string; name: string; role: string; startsAt: string; endsAt: string; state: 'present' | 'expected' | 'left'};
export type EveningSummary = {
    /** Écoutes opened since the start, those of them taken in hand, ended (and written up) tonight */
    opened: number;
    answered: number;
    ended: number;
    transmitted: number;
    /** From the opening to the team's first message, for the écoutes opened and taken in hand tonight (ms) */
    averageWaitMs: number | null;
    longestWaitMs: number | null;
    /** Members who came to the permanence tonight */
    team: number;
};

const reference = (id: number) => String(id).padStart(5, '0');

/** What happened during the permanence, newest first, from `since` (its start, less the early join) to `now`. */
export function buildTimeline(input: {
    since: Date;
    now: Date;
    presences: EveningPresence[];
    managers: EveningManager[];
    tickets: EveningTicket[];
    answers: EveningAnswer[];
}): TimelineItem[] {
    const items: (TimelineItem & {t: number})[] = [];
    const push = (at: Date | null, kind: TimelineKind, name: string | null, ref: string | null) => {
        if (!at || at < input.since || at > input.now) return;
        items.push({t: at.getTime(), at: at.toISOString(), kind, name, reference: ref});
    };
    for (const p of input.presences) {
        push(p.joinedAt, 'arrived', p.name, null);
        push(p.leftAt, 'left', p.name, null);
    }
    for (const m of input.managers) {
        push(m.since, 'manager', m.name, null);
        push(m.until, 'manager_end', m.name, null);
    }
    for (const t of input.tickets) {
        push(t.createdAt, 'opened', null, reference(t.id));
        if (t.statusName === 'closed') push(t.updatedAt, 'ended', t.volunteerName, reference(t.id));
        if (t.statusName === 'commented') push(t.updatedAt, 'transmitted', t.volunteerName, reference(t.id));
    }
    for (const a of input.answers) push(a.at, 'answered', a.name, reference(a.ticketId));
    // The same instant: arrivals before what they did, then by kind's order above
    const order: TimelineKind[] = ['arrived', 'manager', 'opened', 'answered', 'ended', 'transmitted', 'manager_end', 'left'];
    return items
        .sort((a, b) => b.t - a.t || order.indexOf(b.kind) - order.indexOf(a.kind))
        .slice(0, TIMELINE_LIMIT)
        .map(({t: _t, ...item}) => item);
}

/** The evening in figures. */
export function buildSummary(input: {since: Date; presences: EveningPresence[]; tickets: EveningTicket[]; answers: EveningAnswer[]}): EveningSummary {
    const opened = input.tickets.filter(t => t.createdAt >= input.since);
    const waits: number[] = [];
    for (const t of opened) {
        const first = input.answers.filter(a => a.ticketId === t.id).sort((a, b) => a.at.getTime() - b.at.getTime())[0];
        if (first) waits.push(Math.max(0, first.at.getTime() - t.createdAt.getTime()));
    }
    const endedTonight = input.tickets.filter(t => (t.statusName === 'closed' || t.statusName === 'commented') && t.updatedAt >= input.since);
    return {
        opened: opened.length,
        answered: waits.length,
        ended: endedTonight.length,
        transmitted: endedTonight.filter(t => t.statusName === 'commented').length,
        averageWaitMs: waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length) : null,
        longestWaitMs: waits.length ? Math.max(...waits) : null,
        team: new Set(input.presences.map(p => p.userId)).size,
    };
}

/** Who comes when: each registration on the planning, in its slot's hours (the permanence's when none), by arrival. */
export function buildSchedule(input: {permanence: EveningPermanence; slots: EveningSlot[]; presences: EveningPresence[]}): ScheduleItem[] {
    const items: ScheduleItem[] = [];
    for (const slot of input.slots) {
        const startsAt = slot.startsAt ?? input.permanence.start;
        const endsAt = slot.endsAt ?? input.permanence.end;
        for (const r of slot.registrations) {
            const rows = input.presences.filter(p => p.userId === r.userId);
            const state = rows.some(p => !p.leftAt) ? 'present' : rows.length ? 'left' : 'expected';
            items.push({userId: r.userId, name: r.name, role: slot.role, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), state});
        }
    }
    return items.sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.name.localeCompare(b.name, 'fr'));
}

export interface PermanenceEveningDeps {
    authenticate: (req: any) => Promise<string | null | undefined>;
    getPermissions: (userId: string) => Promise<string[]>;
    managerIds: () => Promise<string[]>;
    permanence: () => Promise<EveningPermanence | null>;
    read: (permanence: EveningPermanence, since: Date) => Promise<{
        presences: EveningPresence[];
        managers: EveningManager[];
        tickets: EveningTicket[];
        answers: EveningAnswer[];
        slots: EveningSlot[];
    }>;
    now: () => Date;
}

const nameOf = (u: {name: string; displayUsername: string | null} | null) => (u ? u.displayUsername || u.name : 'Bénévole');
const userSelect = {select: {name: true, displayUsername: true}} as const;
const isPerson = (userId: string) => userId === 'guest' || userId.startsWith('guest_');

export const permanenceEveningDefaultDeps: PermanenceEveningDeps = {
    authenticate,
    getPermissions: getUserPermissions,
    managerIds: () => activeManagerIds(),
    permanence: async () => {
        const p = await referencePermanence();
        return p ? {id: p.id, start: p.start, end: p.end} : null;
    },
    read: async (permanence, since) => {
        const [presences, managers, tickets, slots] = await Promise.all([
            prisma.permanencePresence.findMany({where: {eventId: permanence.id}, select: {userId: true, joinedAt: true, leftAt: true, user: userSelect}}),
            prisma.permanenceManager.findMany({where: {eventId: permanence.id}, select: {userId: true, since: true, until: true, user: userSelect}}),
            // Opened during the permanence, or still open from before (ended or written up tonight)
            prisma.ticket.findMany({
                where: {OR: [{createdAt: {gte: since}}, {updatedAt: {gte: since}, statusName: {in: ['closed', 'commented']}}]},
                select: {id: true, createdAt: true, updatedAt: true, statusName: true, channelId: true, user: userSelect},
            }),
            prisma.roleSlot.findMany({
                where: {eventId: permanence.id},
                select: {role: true, startsAt: true, endsAt: true, registrations: {where: {status: 'confirmed'}, select: {userId: true, user: userSelect}}},
            }),
        ]);
        const channels = tickets.map(t => t.channelId).filter((c): c is string => !!c);
        // The team's first message in each écoute: when it was taken in hand, and by whom
        const firsts = channels.length ? await prisma.message.findMany({
            where: {channelId: {in: channels}, userId: {not: null}, internal: false, createdAt: {gte: since}},
            orderBy: {createdAt: 'asc'},
            select: {channelId: true, createdAt: true, userId: true, user: userSelect},
        }) : [];
        const answers: EveningAnswer[] = [];
        const seen = new Set<string>();
        for (const m of firsts) {
            if (!m.userId || isPerson(m.userId) || seen.has(m.channelId)) continue;
            seen.add(m.channelId);
            const ticket = tickets.find(t => t.channelId === m.channelId);
            if (ticket) answers.push({ticketId: ticket.id, at: m.createdAt, name: nameOf(m.user)});
        }
        return {
            presences: presences.map(p => ({userId: p.userId, name: nameOf(p.user), joinedAt: p.joinedAt, leftAt: p.leftAt})),
            managers: managers.map(m => ({userId: m.userId, name: nameOf(m.user), since: m.since, until: m.until})),
            tickets: tickets.map(t => ({id: t.id, createdAt: t.createdAt, updatedAt: t.updatedAt, statusName: t.statusName, volunteerName: t.user ? nameOf(t.user) : null})),
            answers,
            slots: slots.map(s => ({role: s.role, startsAt: s.startsAt, endsAt: s.endsAt, registrations: s.registrations.map(r => ({userId: r.userId, name: nameOf(r.user)}))})),
        };
    },
    now: () => new Date(),
};

export async function registerPermanenceEveningRoutes(app: FastifyInstance, deps: PermanenceEveningDeps = permanenceEveningDefaultDeps) {
    // GET /v1/permanence/evening → {permanence, timeline, schedule, summary}
    app.get('/v1/permanence/evening', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send({error: 'unauthorized'});
        if (!canBeManager(await deps.getPermissions(userId)) || !(await deps.managerIds()).includes(userId)) {
            return reply.status(403).send({error: 'not_active_manager'});
        }
        const permanence = await deps.permanence();
        if (!permanence) return reply.send({permanence: null, timeline: [], schedule: [], summary: null});
        const now = deps.now();
        const since = new Date(permanence.start.getTime() - JOIN_EARLY_MINUTES * 60_000);
        const data = await deps.read(permanence, since);
        return reply.send({
            permanence: {id: permanence.id, start: permanence.start.toISOString(), end: permanence.end.toISOString()},
            timeline: buildTimeline({since, now, ...data}),
            schedule: buildSchedule({permanence, slots: data.slots, presences: data.presences}),
            summary: buildSummary({since, ...data}),
        });
    });
}
