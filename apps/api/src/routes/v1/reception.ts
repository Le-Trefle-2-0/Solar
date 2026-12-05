import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {broadcast} from '../../lib/broadcast.js';
import {getUserPermissions, hasPermission} from '../../lib/permissions.js';
import {pausedPermanenceId, RECEPTION_PAUSED_KEY, runningPermanence} from '../../lib/permanenceStatus.js';

/**
 * Pausing reception during a permanence: no new écoute opens (website or Discord) while the team is
 * overwhelmed; écoutes in progress go on. Pausing needs "permanence.close" (switching the contact
 * off), resuming "permanence.open" (switching it on). A pause holds for its permanence only: the
 * next one opens as planned. Unlike the widget switch of the settings, it never cuts an écoute.
 */

export interface ReceptionDeps {
    authenticate: (req: any) => Promise<string | null | undefined>;
    getPermissions: (userId: string) => Promise<string[]>;
    running: (now: Date) => Promise<{id: string; title: string; end: Date} | null>;
    pausedId: () => Promise<string | null>;
    setPaused: (eventId: string | null) => Promise<void>;
    notify: (data: unknown) => Promise<void>;
}

const defaultDeps: ReceptionDeps = {
    authenticate,
    getPermissions: getUserPermissions,
    running: async (now) => runningPermanence(await prisma.event.findMany({
        where: {start: {lte: now}, end: {gt: now}, cancelledAt: null},
        select: {id: true, title: true, start: true, end: true},
    }), now),
    pausedId: pausedPermanenceId,
    setPaused: async (eventId) => {
        if (eventId) {
            await prisma.settings.upsert({where: {key: RECEPTION_PAUSED_KEY}, update: {value: eventId}, create: {key: RECEPTION_PAUSED_KEY, value: eventId}});
        } else {
            await prisma.settings.deleteMany({where: {key: RECEPTION_PAUSED_KEY}});
        }
    },
    notify: (data) => broadcast(null, 'receptionUpdate', data),
};

const bodySchema = z.object({paused: z.boolean()}).strict();

export async function registerReceptionRoutes(app: FastifyInstance, deps: ReceptionDeps = defaultDeps) {
    async function state(userId: string) {
        const [permissions, permanence, pausedId] = await Promise.all([
            deps.getPermissions(userId),
            deps.running(new Date()),
            deps.pausedId(),
        ]);
        return {
            permissions,
            permanence,
            body: {
                permanence: permanence ? {id: permanence.id, title: permanence.title, end: permanence.end.toISOString()} : null,
                paused: !!permanence && pausedId === permanence.id,
                canPause: hasPermission(permissions, 'permanence.close'),
                canResume: hasPermission(permissions, 'permanence.open'),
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
        const {permissions, permanence, body} = await state(userId);
        const needed = parsed.data.paused ? 'permanence.close' : 'permanence.open';
        if (!hasPermission(permissions, needed)) return reply.status(403).send({error: 'forbidden'});
        if (!permanence) return reply.status(409).send({error: 'no_permanence'});
        if (body.paused !== parsed.data.paused) {
            await deps.setPaused(parsed.data.paused ? permanence.id : null);
            await deps.notify({paused: parsed.data.paused, eventId: permanence.id});
        }
        return reply.send({...body, paused: parsed.data.paused});
    });
}
