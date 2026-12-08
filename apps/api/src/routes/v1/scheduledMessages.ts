import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {getChannelAccess} from '../../lib/channelAccess.js';
import {postMessage} from '../../lib/postMessage.js';
import {getActor} from '../../lib/permissions.js';

/**
 * Scheduled send (« Programmer l'envoi »): a message written now, sent later (written at 23 h,
 * sent at 9 h). Only its author sees it until then, and may cancel it. Never in an écoute: the
 * person listened to reads it live.
 */

/** From a minute ahead to 30 days ahead */
export const MIN_AHEAD_MS = 60_000;
export const MAX_AHEAD_MS = 30 * 24 * 3600_000;
/** Pending messages per member, all channels together */
export const MAX_PENDING = 25;

export interface ScheduledMessageRow {
    id: string;
    channelId: string;
    content: string;
    replyID: number | null;
    sendAt: Date;
    createdAt: Date;
}

export interface ScheduledMessagesDeps {
    authenticate: (req: any) => Promise<string | null | undefined>;
    /** May write in this channel now */
    canWrite: (userId: string, channelId: string) => Promise<boolean>;
    /** An écoute's channel */
    isTicketChannel: (channelId: string) => Promise<boolean>;
    countPending: (userId: string) => Promise<number>;
    create: (row: Omit<ScheduledMessageRow, 'id' | 'createdAt'> & {userId: string}) => Promise<ScheduledMessageRow>;
    /** The author's own pending messages, in one channel or all */
    listMine: (userId: string, channelId?: string) => Promise<ScheduledMessageRow[]>;
    /** Deletes it if it is the author's; false otherwise (or already sent) */
    removeMine: (userId: string, id: string) => Promise<boolean>;
}

const select = {id: true, channelId: true, content: true, replyID: true, sendAt: true, createdAt: true} as const;

const defaultDeps: ScheduledMessagesDeps = {
    authenticate,
    canWrite: async (userId, channelId) => (await getChannelAccess(userId, channelId)).write,
    isTicketChannel: async channelId => !!(await prisma.ticket.findUnique({where: {channelId}, select: {id: true}})),
    countPending: userId => prisma.scheduledMessage.count({where: {userId}}),
    create: row => prisma.scheduledMessage.create({data: row, select}),
    listMine: (userId, channelId) => prisma.scheduledMessage.findMany({
        where: {userId, ...(channelId ? {channelId} : {})},
        orderBy: {sendAt: 'asc'},
        select,
    }),
    removeMine: async (userId, id) => (await prisma.scheduledMessage.deleteMany({where: {id, userId}})).count > 0,
};

const createSchema = z.object({
    channelId: z.string().min(1).max(64),
    content: z.string().trim().min(1).max(2000),
    replyID: z.number().int().positive().nullish(),
    sendAt: z.string().datetime({offset: true}).transform(v => new Date(v)),
}).strict();

const listSchema = z.object({channelId: z.string().min(1).max(64).optional()});

const view = (row: ScheduledMessageRow) => ({...row, sendAt: row.sendAt.toISOString(), createdAt: row.createdAt.toISOString()});

export async function registerScheduledMessagesRoutes(app: FastifyInstance, deps: ScheduledMessagesDeps = defaultDeps) {
    // POST /v1/scheduled-messages {channelId, content, replyID?, sendAt}
    app.post('/v1/scheduled-messages', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const parsed = createSchema.safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({success: false, error: 'invalid_message'});
        const {channelId, content, replyID, sendAt} = parsed.data;
        const ahead = sendAt.getTime() - Date.now();
        if (ahead < MIN_AHEAD_MS || ahead > MAX_AHEAD_MS) {
            return reply.status(400).send({success: false, error: 'invalid_time', message: "Choisissez un moment entre dans une minute et dans 30 jours."});
        }
        if (!await deps.canWrite(userId, channelId)) return reply.status(403).send({success: false, error: 'forbidden'});
        if (await deps.isTicketChannel(channelId)) {
            return reply.status(400).send({success: false, error: 'ticket_channel', message: "L'envoi programmé n'existe pas dans une écoute."});
        }
        if (await deps.countPending(userId) >= MAX_PENDING) {
            return reply.status(429).send({success: false, error: 'too_many', message: `${MAX_PENDING} messages programmés au plus : envoyez ou annulez-en d'abord.`});
        }
        const row = await deps.create({userId, channelId, content, replyID: replyID ?? null, sendAt});
        // Counted again once written: requests sent together all passed the count above
        if (await deps.countPending(userId) > MAX_PENDING) {
            await deps.removeMine(userId, row.id);
            return reply.status(429).send({success: false, error: 'too_many', message: `${MAX_PENDING} messages programmés au plus : envoyez ou annulez-en d'abord.`});
        }
        return reply.status(201).send({success: true, scheduled: view(row)});
    });

    // GET /v1/scheduled-messages?channelId: my pending messages (never anyone else's)
    app.get('/v1/scheduled-messages', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const parsed = listSchema.safeParse(req.query ?? {});
        if (!parsed.success) return reply.status(400).send({success: false, error: 'invalid_query'});
        const rows = await deps.listMine(userId, parsed.data.channelId);
        return reply.send({success: true, scheduled: rows.map(view)});
    });

    // DELETE /v1/scheduled-messages/:id: cancels one of mine
    app.delete('/v1/scheduled-messages/:id', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const {id} = req.params as {id: string};
        if (!await deps.removeMine(userId, id)) return reply.status(404).send({success: false, error: 'not_found'});
        return reply.send({success: true});
    });
}

/**
 * Sends the messages whose time has come. Each is taken (deleted) before it is sent, so two API
 * instances never send it twice; the author's right to write is checked again then (they may have
 * lost it meanwhile: the message is dropped).
 */
export async function sendDueScheduledMessages(now = new Date()): Promise<number> {
    const due = await prisma.scheduledMessage.findMany({where: {sendAt: {lte: now}}, orderBy: {sendAt: 'asc'}, take: 100});
    let sent = 0;
    for (const row of due) {
        const taken = await prisma.scheduledMessage.deleteMany({where: {id: row.id}});
        if (!taken.count) continue;
        try {
            // A banned, closed or documents-blocked account has no actor: its messages go with it
            if (!await getActor(row.userId) || !(await getChannelAccess(row.userId, row.channelId)).write) {
                console.warn(`[scheduled] ${row.id} dropped: its author may no longer write there`);
                continue;
            }
            const posted = await postMessage({userId: row.userId, channelId: row.channelId, content: row.content, replyID: row.replyID});
            if ('message' in posted) sent++;
        } catch (e) {
            console.warn(`[scheduled] ${row.id} not sent:`, e);
        }
    }
    return sent;
}

export function startScheduledMessages() {
    const run = () => void sendDueScheduledMessages().catch(e => console.warn('[scheduled]', e));
    run();
    return setInterval(run, 20_000);
}
