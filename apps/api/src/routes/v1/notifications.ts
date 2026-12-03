import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';

/** What a volunteer is notified about outside the app (the desktop app for now). */
export interface NotificationPreferences {
    ticketMessage: boolean;
    ticketAssigned: boolean;
    /** A new écoute waiting, for those who may assign écoutes, while on a permanence */
    ticketOpened: boolean;
    permanenceStart: boolean;
    /** Minutes before a permanence starts */
    permanenceLead: number;
    /** An écoute of mine still waiting for its transmission, a while after it ended */
    transmissionReminder: boolean;
    /** A permanence in the coming days with unfilled roles, for those who open permanences */
    planningGaps: boolean;
    /** A manager on a permanence calls for reinforcement */
    reinforcementCalls: boolean;
    /** Reinforcement calls paused until then (time off); null when not paused */
    reinforcementPausedUntil: Date | null;
    /** A direct message from another member */
    directMessage: boolean;
}

export const DEFAULT_PREFERENCES: NotificationPreferences = {
    ticketMessage: true,
    ticketAssigned: true,
    ticketOpened: true,
    permanenceStart: true,
    permanenceLead: 15,
    transmissionReminder: true,
    planningGaps: true,
    reinforcementCalls: true,
    reinforcementPausedUntil: null,
    directMessage: true,
};

export interface UpcomingPermanence {
    id: string;
    title: string;
    start: Date;
    end: Date;
}

export interface NotificationsRouteDeps {
    authenticate: (req: any) => Promise<string | null | undefined>;
    getPreferences: (userId: string) => Promise<NotificationPreferences | null>;
    savePreferences: (userId: string, changes: Partial<NotificationPreferences>) => Promise<NotificationPreferences>;
    /** Permanences the user is confirmed for, not over at `from` and starting before `to` */
    upcomingPermanences: (userId: string, from: Date, to: Date) => Promise<UpcomingPermanence[]>;
    /** A phone of this volunteer; a token already known moves to them (another account signed in) */
    saveDevice?: (userId: string, token: string, platform: string) => Promise<void>;
    /** Only this volunteer's own phone */
    removeDevice?: (userId: string, token: string) => Promise<void>;
    /** The desktop app says it is open (the phone then stays quiet about what it shows) */
    desktopSeen?: (userId: string, at: Date) => Promise<void>;
}

const preferenceFields = {
    ticketMessage: true,
    ticketAssigned: true,
    ticketOpened: true,
    permanenceStart: true,
    permanenceLead: true,
    transmissionReminder: true,
    planningGaps: true,
    reinforcementCalls: true,
    reinforcementPausedUntil: true,
    directMessage: true,
} as const;

const defaultDeps: NotificationsRouteDeps = {
    authenticate,
    getPreferences: (userId) => prisma.notificationPreference.findUnique({where: {userId}, select: preferenceFields}),
    savePreferences: (userId, changes) => prisma.notificationPreference.upsert({
        where: {userId},
        create: {...DEFAULT_PREFERENCES, ...changes, userId},
        update: changes,
        select: preferenceFields,
    }),
    upcomingPermanences: (userId, from, to) => prisma.event.findMany({
        where: {
            // In progress, or starting soon: the app reminds before the start, and knows who is on duty
            start: {lte: to},
            end: {gte: from},
            cancelledAt: null,
            // Registered on one of its roles (or, for older rows, on the permanence itself), and accepted
            OR: [
                {roleSlots: {some: {registrations: {some: {userId, status: 'confirmed'}}}}},
                {registrations: {some: {userId, status: 'confirmed'}}},
            ],
        },
        select: {id: true, title: true, start: true, end: true},
        orderBy: {start: 'asc'},
    }),
    saveDevice: async (userId, token, platform) => {
        await prisma.pushDevice.upsert({where: {token}, create: {userId, token, platform}, update: {userId, platform}});
    },
    removeDevice: async (userId, token) => {
        await prisma.pushDevice.deleteMany({where: {userId, token}});
    },
    desktopSeen: async (userId, at) => {
        await prisma.notificationPreference.upsert({
            where: {userId},
            create: {...DEFAULT_PREFERENCES, userId, desktopSeenAt: at},
            update: {desktopSeenAt: at},
        });
    },
};

/** The longest pause of reinforcement calls. */
const MAX_PAUSE_MS = 366 * 24 * 60 * 60 * 1000;

// The lead times the settings offer
const LEADS = [0, 5, 10, 15, 30, 60] as const;

const preferencesSchema = z.object({
    ticketMessage: z.boolean(),
    ticketAssigned: z.boolean(),
    ticketOpened: z.boolean(),
    permanenceStart: z.boolean(),
    permanenceLead: z.number().int().refine(n => (LEADS as readonly number[]).includes(n), 'unsupported lead time'),
    transmissionReminder: z.boolean(),
    planningGaps: z.boolean(),
    reinforcementCalls: z.boolean(),
    directMessage: z.boolean(),
    // A pause ends in the future, within a year; null resumes the calls
    reinforcementPausedUntil: z.string().datetime({offset: true}).nullable()
        .transform(v => (v === null ? null : new Date(v)))
        .refine(d => d === null || (d.getTime() > Date.now() && d.getTime() < Date.now() + MAX_PAUSE_MS), 'pause out of range'),
}).partial().strict();

/** An Expo push token, as the mobile app gets it. */
const deviceSchema = z.object({
    token: z.string().regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$/),
    platform: z.enum(['ios', 'android']),
}).strict();

/** How far ahead the desktop app looks for permanences (it asks again regularly). */
const UPCOMING_WINDOW_MS = 24 * 60 * 60 * 1000;

export async function registerNotificationsRoutes(app: FastifyInstance, deps: NotificationsRouteDeps = defaultDeps) {
    // GET /v1/notifications/preferences: the signed-in volunteer's choices, defaults when never saved
    app.get('/v1/notifications/preferences', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const preferences = await deps.getPreferences(userId);
        return reply.send({success: true, preferences: {...DEFAULT_PREFERENCES, ...preferences}});
    });

    // PUT /v1/notifications/preferences: changes some of them, for the signed-in volunteer only
    app.put('/v1/notifications/preferences', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const parsed = preferencesSchema.safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({success: false, error: 'invalid_preferences'});
        const preferences = await deps.savePreferences(userId, parsed.data);
        return reply.send({success: true, preferences});
    });

    // POST /v1/notifications/devices: the mobile app's phone, where push notifications go
    app.post('/v1/notifications/devices', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const parsed = deviceSchema.safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({success: false, error: 'invalid_device'});
        await (deps.saveDevice ?? defaultDeps.saveDevice!)(userId, parsed.data.token, parsed.data.platform);
        return reply.send({success: true});
    });

    // DELETE /v1/notifications/devices: signing out of the app stops its notifications
    app.delete('/v1/notifications/devices', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const parsed = deviceSchema.pick({token: true}).safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({success: false, error: 'invalid_device'});
        await (deps.removeDevice ?? defaultDeps.removeDevice!)(userId, parsed.data.token);
        return reply.send({success: true});
    });

    // POST /v1/notifications/desktop-heartbeat: the desktop app, every minute while it is open.
    // For a few minutes after, the phone is not pushed what the desktop app shows itself.
    app.post('/v1/notifications/desktop-heartbeat', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        await (deps.desktopSeen ?? defaultDeps.desktopSeen!)(userId, new Date());
        return reply.send({success: true});
    });

    // GET /v1/notifications/permanences: the permanences the volunteer is confirmed for, in progress
    // or starting within the next day, so the desktop app can announce them and knows who is on duty
    app.get('/v1/notifications/permanences', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const now = Date.now();
        const permanences = await deps.upcomingPermanences(userId, new Date(now), new Date(now + UPCOMING_WINDOW_MS));
        return reply.send({success: true, permanences});
    });
}
