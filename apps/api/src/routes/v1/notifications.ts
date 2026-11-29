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
}

export const DEFAULT_PREFERENCES: NotificationPreferences = {
    ticketMessage: true,
    ticketAssigned: true,
    ticketOpened: true,
    permanenceStart: true,
    permanenceLead: 15,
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
}

const preferenceFields = {
    ticketMessage: true,
    ticketAssigned: true,
    ticketOpened: true,
    permanenceStart: true,
    permanenceLead: true,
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
            // Registered on one of its roles (or, for older rows, on the permanence itself), and accepted
            OR: [
                {roleSlots: {some: {registrations: {some: {userId, status: 'confirmed'}}}}},
                {registrations: {some: {userId, status: 'confirmed'}}},
            ],
        },
        select: {id: true, title: true, start: true, end: true},
        orderBy: {start: 'asc'},
    }),
};

// The lead times the settings offer
const LEADS = [0, 5, 10, 15, 30, 60] as const;

const preferencesSchema = z.object({
    ticketMessage: z.boolean(),
    ticketAssigned: z.boolean(),
    ticketOpened: z.boolean(),
    permanenceStart: z.boolean(),
    permanenceLead: z.number().int().refine(n => (LEADS as readonly number[]).includes(n), 'unsupported lead time'),
}).partial().strict();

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
