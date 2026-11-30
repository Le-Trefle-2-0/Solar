import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {getUserPermissions, hasPermission} from '../../lib/permissions.js';
import {nudgeLiveActivities} from '../../lib/liveActivity.js';
import {presenceDefaultDeps} from './presence.js';

/**
 * The app hands over the push token of the permanence's Live Activity, so the server keeps it
 * current and ends it with the app closed (see lib/liveActivity.ts). Only a manager present in the
 * permanence in progress has one.
 */

export interface LiveActivityDeps {
    authenticate: (req: any) => Promise<string | null | undefined>;
    getPermissions: (userId: string) => Promise<string[]>;
    /** The permanence in progress, if this volunteer is present in it */
    presentIn: (userId: string, now: Date) => Promise<string | null>;
    save: (token: string, userId: string, eventId: string) => Promise<void>;
    remove: (token: string, userId: string) => Promise<void>;
    nudge: () => void;
}

const defaultDeps: LiveActivityDeps = {
    authenticate,
    getPermissions: getUserPermissions,
    presentIn: async (userId, now) => {
        const permanence = await presenceDefaultDeps.currentPermanence(now);
        if (!permanence) return null;
        const present = await prisma.permanencePresence.findFirst({where: {eventId: permanence.id, userId, leftAt: null}, select: {id: true}});
        return present ? permanence.id : null;
    },
    save: async (token, userId, eventId) => {
        await prisma.liveActivityToken.upsert({
            where: {token},
            update: {userId, eventId, lastSent: null},
            create: {token, userId, eventId},
        });
    },
    remove: async (token, userId) => {
        await prisma.liveActivityToken.deleteMany({where: {token, userId}});
    },
    nudge: nudgeLiveActivities,
};

/** An APNs Live Activity token: hexadecimal */
const bodySchema = z.object({token: z.string().regex(/^[0-9a-f]{32,200}$/i)}).strict();

export async function registerLiveActivityRoutes(app: FastifyInstance, deps: LiveActivityDeps = defaultDeps) {
    async function actor(req: any, reply: any) {
        const userId = await deps.authenticate(req);
        if (!userId) {
            reply.status(401).send('unauthorized');
            return null;
        }
        return userId;
    }

    app.post('/v1/permanence/live-activity', async (req, reply) => {
        const userId = await actor(req, reply);
        if (!userId) return;
        const parsed = bodySchema.safeParse(req.body);
        if (!parsed.success) return reply.status(400).send({error: 'invalid_token'});
        if (!hasPermission(await deps.getPermissions(userId), 'tickets.attribute')) return reply.status(403).send({error: 'forbidden'});
        const eventId = await deps.presentIn(userId, new Date());
        if (!eventId) return reply.status(409).send({error: 'not_present'});
        await deps.save(parsed.data.token.toLowerCase(), userId, eventId);
        // The first figures come from the server soon after
        deps.nudge();
        return reply.send({ok: true});
    });

    app.delete('/v1/permanence/live-activity', async (req, reply) => {
        const userId = await actor(req, reply);
        if (!userId) return;
        const parsed = bodySchema.safeParse(req.body);
        if (!parsed.success) return reply.status(400).send({error: 'invalid_token'});
        await deps.remove(parsed.data.token.toLowerCase(), userId);
        return reply.send({ok: true});
    });
}
