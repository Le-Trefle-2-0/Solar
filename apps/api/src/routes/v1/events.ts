import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import {z} from 'zod';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {getActor, hasPermission} from '../../lib/permissions.js';
import {
    cancelEvent,
    CANCEL_REASON_MAX,
    deleteEvent,
    deletePeriod,
    type PeriodPreview,
    previewPeriod,
    restoreEvent,
    findEvent,
    findEventByChannel,
    answerWithdrawal,
    findPlanningRequests,
    findSlotCandidates,
    OverCapConfirmation,
    getEvents,
    getEventsBetween,
    type PlanningRequest,
    registerUserToEvent,
    saveEvent,
    unregisterUserToEvent,
    updateEvent,
    updateRegistrationStatus,
} from '../../lib/eventManager.js';
import {publicMessage} from '../../lib/errors.js';
import type {PlanningActor} from '../../lib/planningRules.js';
import {registerAvailableUsersRoutes} from './availableUsers.js';

const SlotSchema = z.object({
    role: z.string().min(1).max(191),
    goalCount: z.number().int().min(1).max(100),
    /** Older apps: a half of the permanence. */
    part: z.enum(["first", "second"]).nullish(),
    /** The slot's hours, inside the permanence's; none for the whole permanence. */
    startsAt: z.coerce.date().nullish(),
    endsAt: z.coerce.date().nullish(),
});

const EventSchema = z.object({
    title: z.string().min(1).max(191),
    description: z.string().max(2000).optional(),
    start: z.coerce.date(),
    end: z.coerce.date(),
    roleSlots: z.array(SlotSchema).min(1, "Au moins un créneau est requis").max(20),
}).refine(e => e.start < e.end, {message: "Le début de la permanence doit précéder sa fin.", path: ['end']});

const EventUpdateSchema = z.object({
    title: z.string().min(1).max(191).optional(),
    description: z.string().max(2000).optional(),
    start: z.coerce.date().optional(),
    end: z.coerce.date().optional(),
    roleSlots: z.array(SlotSchema.extend({id: z.string().min(1).max(191).optional()})).min(1).max(20).optional(),
});

const SlotTargetSchema = z.object({
    part: z.enum(['first', 'second']).optional(),
    roleSlotId: z.string().min(1).max(191).optional(),
    /** Someone else than the person signed in (register_other_* / unregister_other_*). */
    userId: z.string().min(1).max(191).optional(),
    /** Over the number of places (register_other_all). */
    adminBypass: z.boolean().optional(),
    /** Someone else beyond the weekly cap, once the person acting confirmed. */
    confirmOverCap: z.boolean().optional(),
});

/** One of my registrations, for a permanence that is not over. */
export interface MyRegistration {
    id: string;
    eventId: string;
    roleSlotId: string;
    status: string;
    /** Asked to leave after the deadline: still on the slot until a manager agrees. */
    withdrawalRequested: boolean;
}

/** Cancelling, restoring and deleting permanences, each telling their volunteers (#328, #329). */
export interface PlanningChanges {
    /** Null when there is no such permanence. */
    cancel: (eventId: string, reason: string | null) => Promise<unknown | null>;
    restore: (eventId: string) => Promise<unknown | null>;
    deleteOne: (eventId: string) => Promise<boolean>;
    previewPeriod: (from: Date, to: Date) => Promise<PeriodPreview>;
    /** Null when the period no longer holds `expected` permanences. */
    deletePeriod: (from: Date, to: Date, expected: number) => Promise<{count: number} | null>;
}

export interface EventsDeps {
    authenticate: (req: FastifyRequest) => Promise<string | null | undefined>;
    getActor: (userId: string) => Promise<PlanningActor | null>;
    myRegistrations?: (userId: string, notEndedAt: Date) => Promise<MyRegistration[]>;
    planningRequests?: (actor: PlanningActor) => Promise<PlanningRequest[]>;
    planning?: PlanningChanges;
}

const defaultPlanning: PlanningChanges = {
    cancel: (id, reason) => cancelEvent(id, reason),
    restore: id => restoreEvent(id),
    deleteOne: id => deleteEvent(id),
    previewPeriod: (from, to) => previewPeriod(from, to),
    deletePeriod: (from, to, expected) => deletePeriod(from, to, expected),
};

/** A period of the planning to delete at once: a year at most (#328). */
const PERIOD_MAX_MS = 366 * 24 * 3600_000;
const PeriodSchema = z.object({from: z.coerce.date(), to: z.coerce.date()})
    .refine(p => p.from < p.to, {message: "La fin de la période doit suivre son début."})
    .refine(p => p.to.getTime() - p.from.getTime() <= PERIOD_MAX_MS, {message: "Une période d'un an au plus."});

const CancelSchema = z.object({reason: z.string().max(CANCEL_REASON_MAX, `Un motif de ${CANCEL_REASON_MAX} caractères au plus.`).nullish()});

const findMyRegistrations = async (userId: string, notEndedAt: Date): Promise<MyRegistration[]> =>
    (await prisma.eventRegistration.findMany({
        where: {userId, roleSlot: {event: {end: {gte: notEndedAt}}}},
        select: {id: true, roleSlotId: true, status: true, withdrawalRequestedAt: true, roleSlot: {select: {eventId: true}}},
    })).map(r => ({
        id: r.id,
        eventId: r.roleSlot.eventId,
        roleSlotId: r.roleSlotId,
        status: r.status,
        withdrawalRequested: !!r.withdrawalRequestedAt,
    }));

const defaultDeps: EventsDeps = {
    authenticate,
    getActor,
    myRegistrations: findMyRegistrations,
    planningRequests: actor => findPlanningRequests(actor),
    planning: defaultPlanning,
};

export async function registerEventsRoutes(app: FastifyInstance, deps: EventsDeps = defaultDeps) {
    const planning = deps.planning ?? defaultPlanning;
    /** The signed-in person with their roles and permissions, or null once a 401 is sent. */
    async function actorOf(req: FastifyRequest, reply: FastifyReply): Promise<PlanningActor | null> {
        const userId = await deps.authenticate(req);
        const actor = userId ? await deps.getActor(userId) : null;
        if (!actor) {
            reply.status(401).send('unauthorized');
            return null;
        }
        return actor;
    }

    async function requirePermission(req: FastifyRequest, reply: FastifyReply, permission: string) {
        const actor = await actorOf(req, reply);
        if (!actor) return null;
        if (!hasPermission(actor.permissions, permission)) {
            reply.status(403).send({success: false, message: `Accès refusé : permission ${permission} requise`});
            return null;
        }
        return actor;
    }

    const fail = (req: FastifyRequest, reply: FastifyReply, err: unknown) => {
        if (err instanceof z.ZodError) {
            return reply.status(400).send({success: false, message: err.issues[0]?.message, errors: err.flatten()});
        }
        req.log.error(err);
        const message = publicMessage(err);
        return reply.status(message === 'internal_error' ? 500 : 400).send({success: false, message});
    };

    // Default slots pre-filled when creating an event. Only what the planning needs, for those who
    // can create events: the rest of the settings stays behind settings.manage.
    app.get('/v1/events/default-slots', async (req, reply) => {
        if (!await requirePermission(req, reply, 'permanence.open')) return;
        const setting = await prisma.settings.findUnique({where: {key: 'planning_default_slots'}});
        let slots: unknown = [];
        try {
            slots = setting ? JSON.parse(setting.value) : [];
        } catch {
            slots = [];
        }
        return reply.send({success: true, slots: Array.isArray(slots) ? slots : []});
    });

    // GET /v1/events/registrations/mine: my registrations to permanences not over yet, so the
    // planning list can mark them without loading each permanence (mobile app)
    app.get('/v1/events/registrations/mine', async (req, reply) => {
        const actor = await actorOf(req, reply);
        if (!actor) return;
        try {
            const registrations = await (deps.myRegistrations ?? findMyRegistrations)(actor.id, new Date());
            return reply.send({success: true, registrations});
        } catch (err) {
            return fail(req, reply, err);
        }
    });

    // GET /v1/events/requests: what waits for me as a manager, registrations and withdrawals
    // asked after the deadline on the slots I may handle (empty for everyone else)
    app.get('/v1/events/requests', async (req, reply) => {
        const actor = await actorOf(req, reply);
        if (!actor) return;
        try {
            const requests = await (deps.planningRequests ?? findPlanningRequests)(actor);
            return reply.send({success: true, requests});
        } catch (err) {
            return fail(req, reply, err);
        }
    });

    // GET /v1/events: every permanence with its counts; with ?from&to (at most 6 weeks apart), the
    // permanences starting in that range with who is on each slot (a week of the website's planning)
    app.get('/v1/events', async (req, reply) => {
        if (!await actorOf(req, reply)) return;
        try {
            const range = z.object({from: z.coerce.date(), to: z.coerce.date()})
                // 6 weeks, plus the hour a change of time zone offset adds (a month grid of 6 weeks in October)
                .refine(r => r.from < r.to && r.to.getTime() - r.from.getTime() <= 42 * 24 * 3600_000 + 3600_000,
                    {message: "Période invalide (6 semaines au plus)."})
                .safeParse(req.query);
            const {from, to} = (req.query ?? {}) as {from?: string; to?: string};
            if (from || to) {
                if (!range.success) return reply.status(400).send({success: false, message: range.error.issues[0]?.message});
                return reply.send({success: true, events: await getEventsBetween(range.data.from, range.data.to)});
            }
            return reply.send({success: true, events: await getEvents()});
        } catch (err) {
            return fail(req, reply, err);
        }
    });

    app.post('/v1/events', async (req, reply) => {
        const actor = await requirePermission(req, reply, 'permanence.open');
        if (!actor) return;
        try {
            const validated = EventSchema.parse(req.body);
            // The author is the person signed in, never a value sent by the browser (#269)
            const event = await saveEvent({
                ...validated,
                userId: actor.id,
                roleSlots: validated.roleSlots.map(s => ({...s, part: s.part ?? undefined})),
            });
            return reply.status(201).send({success: true, event});
        } catch (err) {
            return fail(req, reply, err);
        }
    });

    // GET /v1/events/getAvailable lives in availableUsers.ts
    await registerAvailableUsersRoutes(app);

    app.get('/v1/events/channel/:channelId', async (req, reply) => {
        if (!await actorOf(req, reply)) return;
        const {channelId} = req.params as { channelId: string };
        try {
            const event = await findEventByChannel(channelId);
            if (!event) return reply.status(404).send({success: false, message: "Event not found for this channel"});
            return reply.send({success: true, event});
        } catch (err) {
            return fail(req, reply, err);
        }
    });

    app.get('/v1/events/:id', async (req, reply) => {
        if (!await actorOf(req, reply)) return;
        const {id} = req.params as { id: string };
        try {
            const event = await findEvent(id);
            if (!event) return reply.status(404).send({success: false, message: "Event not found"});
            return reply.send({success: true, event});
        } catch (err) {
            return fail(req, reply, err);
        }
    });

    // Editing a permanence needs the same permission as creating one (#221)
    app.put('/v1/events/:id', async (req, reply) => {
        if (!await requirePermission(req, reply, 'permanence.open')) return;
        const {id} = req.params as { id: string };
        try {
            const changes = EventUpdateSchema.parse(req.body);
            const event = await updateEvent(id, changes);
            return reply.send({success: true, event});
        } catch (err) {
            return fail(req, reply, err);
        }
    });

    // Deleting a permanence tells its volunteers, as deleting a period does
    app.delete('/v1/events/:id', async (req, reply) => {
        if (!await requirePermission(req, reply, 'permanence.close')) return;
        const {id} = req.params as { id: string };
        try {
            if (!await planning.deleteOne(id)) return reply.status(404).send({success: false, message: "Event not found"});
            return reply.send({success: true});
        } catch (err) {
            return fail(req, reply, err);
        }
    });

    // Cancelling without deleting, with an optional reason; restoring undoes it (#329)
    app.post('/v1/events/:id/cancel', async (req, reply) => {
        if (!await requirePermission(req, reply, 'permanence.close')) return;
        const {id} = req.params as { id: string };
        try {
            const {reason} = CancelSchema.parse(req.body ?? {});
            const event = await planning.cancel(id, reason ?? null);
            if (!event) return reply.status(404).send({success: false, message: "Permanence introuvable."});
            return reply.send({success: true, event});
        } catch (err) {
            return fail(req, reply, err);
        }
    });

    app.post('/v1/events/:id/restore', async (req, reply) => {
        if (!await requirePermission(req, reply, 'permanence.close')) return;
        const {id} = req.params as { id: string };
        try {
            const event = await planning.restore(id);
            if (!event) return reply.status(404).send({success: false, message: "Permanence introuvable."});
            return reply.send({success: true, event});
        } catch (err) {
            return fail(req, reply, err);
        }
    });

    // GET /v1/events/period?from&to: what deleting the permanences starting in that period would
    // remove, and how many volunteers would be told (#328)
    app.get('/v1/events/period', async (req, reply) => {
        if (!await requirePermission(req, reply, 'permanence.close')) return;
        try {
            const {from, to} = PeriodSchema.parse(req.query ?? {});
            return reply.send({success: true, ...await planning.previewPeriod(from, to)});
        } catch (err) {
            return fail(req, reply, err);
        }
    });

    // POST /v1/events/period/delete {from, to, expected}: deletes them, only if the planning still
    // holds the number the manager confirmed (409 otherwise, to preview again)
    app.post('/v1/events/period/delete', async (req, reply) => {
        if (!await requirePermission(req, reply, 'permanence.close')) return;
        try {
            const body = req.body ?? {};
            const {from, to} = PeriodSchema.parse(body);
            const {expected} = z.object({expected: z.number().int().min(1)}).parse(body);
            const result = await planning.deletePeriod(from, to, expected);
            if (!result) {
                return reply.status(409).send({success: false, message: "Le planning a changé depuis l'aperçu : vérifiez à nouveau la période."});
            }
            return reply.send({success: true, deleted: result.count});
        } catch (err) {
            return fail(req, reply, err);
        }
    });

    // Members who can be put on a slot by someone else (#285)
    app.get('/v1/events/:id/slots/:slotId/candidates', async (req, reply) => {
        const actor = await actorOf(req, reply);
        if (!actor) return;
        const {id, slotId} = req.params as { id: string, slotId: string };
        try {
            return reply.send({success: true, users: await findSlotCandidates(id, slotId, actor)});
        } catch (err) {
            return fail(req, reply, err);
        }
    });

    app.post('/v1/events/:id/register', async (req, reply) => {
        const actor = await actorOf(req, reply);
        if (!actor) return;
        const {id} = req.params as { id: string };
        try {
            // adminBypass (older clients) no longer matters: a slot's number is a target, not a limit
            const {part, roleSlotId, userId, confirmOverCap} = SlotTargetSchema.parse(req.body ?? {});
            const registration = await registerUserToEvent(
                {eventId: id, part, roleSlotId, targetUserId: userId ?? actor.id, confirmOverCap},
                actor,
            );
            return reply.send({success: true, registration});
        } catch (err) {
            // Beyond the weekly cap: the manager confirms, then sends again with confirmOverCap
            if (err instanceof OverCapConfirmation) {
                return reply.status(409).send({
                    success: false, code: 'over_cap', cap: err.cap, count: err.count,
                    message: `Cette personne est déjà inscrite à ${err.count} permanence${err.count > 1 ? 's' : ''} cette semaine (maximum conseillé : ${err.cap}).`,
                });
            }
            return fail(req, reply, err);
        }
    });

    app.post('/v1/events/:id/unregister', async (req, reply) => {
        const actor = await actorOf(req, reply);
        if (!actor) return;
        const {id} = req.params as { id: string };
        try {
            const {part, roleSlotId, userId} = SlotTargetSchema.parse(req.body ?? {});
            const registration = await unregisterUserToEvent(
                {eventId: id, part, roleSlotId, targetUserId: userId ?? actor.id},
                actor,
            );
            return reply.send({success: true, registration});
        } catch (err) {
            return fail(req, reply, err);
        }
    });

    // Same as /unregister with a userId, kept for existing clients
    app.post('/v1/events/:id/remove-user', async (req, reply) => {
        const actor = await actorOf(req, reply);
        if (!actor) return;
        const {id} = req.params as { id: string };
        try {
            const {userId, roleSlotId} = SlotTargetSchema.parse(req.body ?? {});
            if (!userId) return reply.status(400).send({success: false, message: "userId is required"});
            const registration = await unregisterUserToEvent({eventId: id, roleSlotId, targetUserId: userId}, actor);
            return reply.send({success: true, registration});
        } catch (err) {
            return fail(req, reply, err);
        }
    });

    app.post('/v1/events/registrations/:registrationId/status', async (req, reply) => {
        const actor = await actorOf(req, reply);
        if (!actor) return;
        const {registrationId} = req.params as { registrationId: string };
        try {
            const {status} = z.object({status: z.enum(['confirmed', 'rejected'])}).parse(req.body ?? {});
            await updateRegistrationStatus(registrationId, status, actor);
            return reply.send({success: true});
        } catch (err) {
            return fail(req, reply, err);
        }
    });

    // A request to leave after the deadline: a manager approves or refuses it, the volunteer may cancel it
    app.post('/v1/events/registrations/:registrationId/withdrawal', async (req, reply) => {
        const actor = await actorOf(req, reply);
        if (!actor) return;
        const {registrationId} = req.params as { registrationId: string };
        try {
            const {decision} = z.object({decision: z.enum(['approve', 'refuse', 'cancel'])}).parse(req.body ?? {});
            await answerWithdrawal(registrationId, decision, actor);
            return reply.send({success: true});
        } catch (err) {
            return fail(req, reply, err);
        }
    });
}
