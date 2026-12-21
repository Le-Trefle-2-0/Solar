import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {prisma} from '../../prisma.js';
import {authenticate, sessionIdOf} from '../../auth.js';
import {formatDaysOff, parseDaysOff, QUIET_STEP_MINUTES, scheduledQuietUntil, quietPreferencesOf} from '../../lib/quietTime.js';
import {quietReasons} from '../../lib/quietUsers.js';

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
    /** Available for voice reinforcements too (those who may take voice écoutes) */
    reinforcementVoice: boolean;
    /** A direct message from another member */
    directMessage: boolean;
    /** Mentions and direct messages only during my permanences (digital well-being) */
    onDutyOnly: boolean;
    /** Ne pas déranger every day from quietStart to quietEnd (minutes after midnight, Paris time) */
    quietHours: boolean;
    quietStart: number;
    quietEnd: number;
    /** Days off (ISO weekdays, 1 Monday … 7 Sunday): Ne pas déranger all day */
    daysOff: number[];
    /** The private « pense à te reposer » message */
    restReminder: boolean;
    /** A problem I reported was taken up (a GitHub issue), then fixed (lib/bugReportSync.ts) */
    bugReports: boolean;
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
    reinforcementVoice: false,
    directMessage: true,
    onDutyOnly: true,
    quietHours: true,
    quietStart: 22 * 60,
    quietEnd: 8 * 60,
    daysOff: [],
    restReminder: true,
    bugReports: true,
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
    /** `sessionId`: the sign-in that registers it, the phone's registration ending with it */
    saveDevice?: (userId: string, token: string, platform: string, sessionId: string | null) => Promise<void>;
    /** Only this volunteer's own phone */
    removeDevice?: (userId: string, token: string) => Promise<void>;
    /** The desktop app says it is open (the phone then stays quiet about what it shows) */
    desktopSeen?: (userId: string, at: Date) => Promise<void>;
    /** Why Solar leaves this member alone now, if it does (lib/quietTime.ts) */
    quietNow?: (userId: string, now: number) => Promise<QuietState>;
}

/** Shown to the member only: why their notifications are silent, and until when if their schedule says so. */
export interface QuietState {
    reason: 'dnd' | 'quietHours' | 'dayOff' | 'offDuty' | null;
    /** The end of quiet hours or of a day off (ms); null otherwise */
    until: number | null;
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
    reinforcementVoice: true,
    directMessage: true,
    onDutyOnly: true,
    quietHours: true,
    quietStart: true,
    quietEnd: true,
    daysOff: true,
    restReminder: true,
    bugReports: true,
} as const;

type StoredPreferences = Omit<NotificationPreferences, 'daysOff'> & {daysOff: string};

/** Days off are stored as "1,3,7". */
const fromStored = (row: StoredPreferences | null): NotificationPreferences | null =>
    row && {...row, daysOff: parseDaysOff(row.daysOff)};

function toStored(changes: Partial<NotificationPreferences>): Partial<StoredPreferences> {
    const {daysOff, ...rest} = changes;
    return daysOff === undefined ? rest : {...rest, daysOff: formatDaysOff(daysOff)};
}

const defaultDeps: NotificationsRouteDeps = {
    authenticate,
    getPreferences: async (userId) => fromStored(await prisma.notificationPreference.findUnique({where: {userId}, select: preferenceFields})),
    savePreferences: async (userId, changes) => fromStored(await prisma.notificationPreference.upsert({
        where: {userId},
        create: {...toStored(DEFAULT_PREFERENCES), ...toStored(changes), userId},
        update: toStored(changes),
        select: preferenceFields,
    }))!,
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
    saveDevice: async (userId, token, platform, sessionId) => {
        await prisma.pushDevice.upsert({where: {token}, create: {userId, token, platform, sessionId}, update: {userId, platform, sessionId}});
    },
    removeDevice: async (userId, token) => {
        await prisma.pushDevice.deleteMany({where: {userId, token}});
    },
    quietNow: async (userId, now) => {
        const reason = (await quietReasons([userId], now)).get(userId) ?? null;
        const row = await prisma.notificationPreference.findUnique({where: {userId}, select: preferenceFields});
        const until = reason === 'quietHours' || reason === 'dayOff' ? scheduledQuietUntil(quietPreferencesOf(row), now) : null;
        return {reason, until};
    },
    desktopSeen: async (userId, at) => {
        await prisma.notificationPreference.upsert({
            where: {userId},
            create: {...toStored(DEFAULT_PREFERENCES), userId, desktopSeenAt: at},
            update: {desktopSeenAt: at},
        });
    },
};

/** The longest pause of reinforcement calls. */
const MAX_PAUSE_MS = 366 * 24 * 60 * 60 * 1000;

// The lead times the settings offer
const LEADS = [0, 5, 10, 15, 30, 60] as const;

/** Minutes after midnight, by quarter of an hour */
const quarterOfAnHour = z.number().int().min(0).max(24 * 60 - QUIET_STEP_MINUTES).refine(n => n % QUIET_STEP_MINUTES === 0, 'by quarter of an hour');

const preferencesSchema = z.object({
    ticketMessage: z.boolean(),
    ticketAssigned: z.boolean(),
    ticketOpened: z.boolean(),
    permanenceStart: z.boolean(),
    permanenceLead: z.number().int().refine(n => (LEADS as readonly number[]).includes(n), 'unsupported lead time'),
    transmissionReminder: z.boolean(),
    planningGaps: z.boolean(),
    reinforcementCalls: z.boolean(),
    reinforcementVoice: z.boolean(),
    directMessage: z.boolean(),
    onDutyOnly: z.boolean(),
    quietHours: z.boolean(),
    quietStart: quarterOfAnHour,
    quietEnd: quarterOfAnHour,
    daysOff: z.array(z.number().int().min(1).max(7)).max(7),
    restReminder: z.boolean(),
    bugReports: z.boolean(),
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

    // GET /v1/notifications/quiet: whether Solar leaves me alone now, and why (only for myself):
    // the website and the apps keep mentions and direct messages silent then
    app.get('/v1/notifications/quiet', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const quiet = deps.quietNow ? await deps.quietNow(userId, Date.now()) : {reason: null, until: null};
        return reply.send({success: true, quiet});
    });

    // POST /v1/notifications/devices: the mobile app's phone, where push notifications go
    app.post('/v1/notifications/devices', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const parsed = deviceSchema.safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({success: false, error: 'invalid_device'});
        await (deps.saveDevice ?? defaultDeps.saveDevice!)(userId, parsed.data.token, parsed.data.platform, await sessionIdOf(req));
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
