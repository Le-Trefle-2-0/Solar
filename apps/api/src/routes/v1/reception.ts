import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {broadcast} from '../../lib/broadcast.js';
import {getUserPermissions, hasPermission} from '../../lib/permissions.js';
import {cutoffTime, pausedPermanenceId, RECEPTION_PAUSED_KEY, receptionCutoffMinutes, runningPermanence} from '../../lib/permanenceStatus.js';
import {isActiveManager, managersChanged} from '../../lib/activeManagers.js';

/**
 * Pausing reception during a permanence: no new écoute opens (website or Discord) while the team is
 * overwhelmed; écoutes in progress go on. Pausing needs "permanence.close" (switching the contact
 * off), resuming "permanence.open" (switching it on); the permanence's active manager may do both,
 * from its dashboard. A pause holds for its permanence only: the next one opens as planned. Unlike
 * the widget switch of the settings, it never cuts an écoute.
 *
 * Closing the permanence before its planned end (permanence.close, or its active manager): it ends
 * now, as if planned so (the website and Discord show it closed, the next one opens as planned),
 * the planned end is kept. Écoutes in progress go on, and those waiting stay with its managers,
 * as after any permanence. Discord shows the information message until the planned end.
 *
 * Reopening a permanence closed early (permanence.open, or its active manager, as resuming): until
 * its planned end, it runs again as planned, with its team and its chat; a pause it had is not.
 */

export interface ReceptionDeps {
    authenticate: (req: any) => Promise<string | null | undefined>;
    getPermissions: (userId: string) => Promise<string[]>;
    running: (now: Date) => Promise<{id: string; title: string; end: Date} | null>;
    pausedId: () => Promise<string | null>;
    /** Minutes before the end when new écoutes stop on their own (0: until the end). */
    cutoffMinutes: () => Promise<number>;
    setPaused: (eventId: string | null) => Promise<void>;
    /** Whether the member is an active manager of the permanence now. */
    isActiveManager: (userId: string, permissions: string[]) => Promise<boolean>;
    /** Ends the permanence now, keeping its planned end. */
    closeEarly: (eventId: string, now: Date) => Promise<void>;
    /** The permanence closed early whose planned end has not come yet (the latest), or null. */
    closedEarly: (now: Date) => Promise<{id: string; title: string; end: Date; plannedEnd: Date} | null>;
    /** Runs it again until its planned end. */
    reopen: (eventId: string) => Promise<void>;
    /** Tells the team (event for the volunteers) and the Discord bot. */
    notify: (event: string, data: unknown) => Promise<void>;
}

const defaultDeps: ReceptionDeps = {
    authenticate,
    getPermissions: getUserPermissions,
    running: async (now) => runningPermanence(await prisma.event.findMany({
        where: {start: {lte: now}, end: {gt: now}, cancelledAt: null},
        select: {id: true, title: true, start: true, end: true},
    }), now),
    pausedId: pausedPermanenceId,
    cutoffMinutes: receptionCutoffMinutes,
    setPaused: async (eventId) => {
        if (eventId) {
            await prisma.settings.upsert({where: {key: RECEPTION_PAUSED_KEY}, update: {value: eventId}, create: {key: RECEPTION_PAUSED_KEY, value: eventId}});
        } else {
            await prisma.settings.deleteMany({where: {key: RECEPTION_PAUSED_KEY}});
        }
    },
    isActiveManager,
    closeEarly: async (eventId, now) => {
        const event = await prisma.event.findUnique({where: {id: eventId}, select: {end: true, plannedEnd: true}});
        if (!event) return;
        await prisma.event.update({where: {id: eventId}, data: {end: now, plannedEnd: event.plannedEnd ?? event.end}});
        managersChanged();
    },
    closedEarly: async (now) => {
        const event = await prisma.event.findFirst({
            where: {end: {lte: now}, plannedEnd: {gt: now}, cancelledAt: null},
            orderBy: {end: 'desc'},
            select: {id: true, title: true, end: true, plannedEnd: true},
        });
        return event?.plannedEnd ? {...event, plannedEnd: event.plannedEnd} : null;
    },
    reopen: async (eventId) => {
        const event = await prisma.event.findUnique({where: {id: eventId}, select: {plannedEnd: true}});
        if (!event?.plannedEnd) return;
        await prisma.event.update({where: {id: eventId}, data: {end: event.plannedEnd, plannedEnd: null}});
        managersChanged();
    },
    notify: async (event, data) => {
        await broadcast(null, event, data);
        // The bot shows the change in the channel of the « Ouvrir une écoute » button right away
        await broadcast(null, 'permanenceUpdate', {updatedAt: Date.now()}, {audience: 'bots'});
    },
};

const bodySchema = z.object({paused: z.boolean()}).strict();
const closeSchema = z.object({eventId: z.string().min(1).max(64)}).strict();

export async function registerReceptionRoutes(app: FastifyInstance, deps: ReceptionDeps = defaultDeps) {
    async function state(userId: string) {
        const now = new Date();
        const [permissions, permanence, pausedId, cutoffMinutes] = await Promise.all([
            deps.getPermissions(userId),
            deps.running(now),
            deps.pausedId(),
            deps.cutoffMinutes(),
        ]);
        // Another permanence running: the one closed early stays so
        const closed = permanence ? null : await deps.closedEarly(now);
        const manager = await deps.isActiveManager(userId, permissions);
        const cutoff = permanence && cutoffMinutes > 0 ? cutoffTime(permanence.end, cutoffMinutes) : null;
        return {
            permissions,
            permanence,
            closed,
            body: {
                permanence: permanence ? {id: permanence.id, title: permanence.title, end: permanence.end.toISOString()} : null,
                paused: !!permanence && pausedId === permanence.id,
                /** When new écoutes stop on their own before the end, and whether that time has come */
                cutoffAt: cutoff?.toISOString() ?? null,
                cutOff: !!cutoff && now.getTime() >= cutoff.getTime(),
                canPause: manager || hasPermission(permissions, 'permanence.close'),
                canResume: manager || hasPermission(permissions, 'permanence.open'),
                canClose: manager || hasPermission(permissions, 'permanence.close'),
                /** The permanence closed early, which may run again until its planned end */
                closed: closed ? {id: closed.id, title: closed.title, closedAt: closed.end.toISOString(), plannedEnd: closed.plannedEnd.toISOString()} : null,
                canReopen: !!closed && (manager || hasPermission(permissions, 'permanence.open')),
            },
        };
    }

    // GET /v1/permanence/reception: whether the running permanence takes new écoutes
    app.get('/v1/permanence/reception', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        return reply.send((await state(userId)).body);
    });

    // POST /v1/permanence/reception {paused}: pause or resume, for the running permanence
    app.post('/v1/permanence/reception', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const parsed = bodySchema.safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({error: 'invalid_body'});
        const {permanence, body} = await state(userId);
        if (!(parsed.data.paused ? body.canPause : body.canResume)) return reply.status(403).send({error: 'forbidden'});
        if (!permanence) return reply.status(409).send({error: 'no_permanence'});
        if (body.paused !== parsed.data.paused) {
            await deps.setPaused(parsed.data.paused ? permanence.id : null);
            await deps.notify('receptionUpdate', {paused: parsed.data.paused, eventId: permanence.id});
        }
        return reply.send({...body, paused: parsed.data.paused});
    });

    // POST /v1/permanence/close {eventId}: ends the running permanence now. The id is the one the
    // dashboard showed, so a permanence that took over meanwhile is never closed by mistake.
    app.post('/v1/permanence/close', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const parsed = closeSchema.safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({error: 'invalid_body'});
        const {permanence, body} = await state(userId);
        if (!body.canClose) return reply.status(403).send({error: 'forbidden'});
        if (!permanence || permanence.id !== parsed.data.eventId) return reply.status(409).send({error: 'no_permanence'});
        await deps.closeEarly(permanence.id, new Date());
        // A pause has nothing left to hold
        if (body.paused) await deps.setPaused(null);
        await deps.notify('receptionUpdate', {closed: true, eventId: permanence.id});
        await deps.notify('presenceUpdate', {eventId: permanence.id});
        return reply.send({closed: true});
    });

    // POST /v1/permanence/reopen {eventId}: the permanence closed early runs again until its
    // planned end. The id is the one the dashboard showed.
    app.post('/v1/permanence/reopen', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const parsed = closeSchema.safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({error: 'invalid_body'});
        const {closed, body} = await state(userId);
        if (!closed || closed.id !== parsed.data.eventId) return reply.status(409).send({error: 'not_closed'});
        if (!body.canReopen) return reply.status(403).send({error: 'forbidden'});
        await deps.reopen(closed.id);
        await deps.notify('receptionUpdate', {reopened: true, eventId: closed.id});
        await deps.notify('presenceUpdate', {eventId: closed.id});
        return reply.send({reopened: true});
    });
}
