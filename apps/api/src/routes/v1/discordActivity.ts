import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import {z} from 'zod';
import {prisma} from '../../prisma.js';
import {findBotAccount, readSetup} from '../../lib/discordBotCredentials.js';
import {
    activityGuestUid,
    ActivityAuthError,
    exchangeActivityCode,
    issueActivitySession,
    readClientSecret,
    SESSION_HEADER,
    verifyActivitySession,
} from '../../lib/discordActivity.js';
import {signWidgetSession} from '../../lib/widgetSession.js';
import {neutralizeHtml} from '../../lib/sanitize.js';
import {issueVoiceToken, voiceLink} from '../../lib/voiceToken.js';
import {APP_URL} from '../../env.js';
import {limitPerMinute} from '../../lib/rateLimit.js';
import {noticeFor} from '../../lib/receptionNotice.js';
import {broadcast} from '../../lib/broadcast.js';
import {defaultBotBridgeDeps, type BotBridgeDeps, type BotTicket} from './botBridge.js';

/**
 * The Discord Activity's routes (see lib/discordActivity.ts): the person opens, follows and closes
 * their écoute from Solar's page inside Discord. Their messages are stored in Solar only. The
 * écoute is a Discord écoute like the bot's (same ticket, same volunteers' view), marked as
 * followed in the Activity: the bot then only tells them in private messages, without the
 * content, that an answer is waiting. The écoute never goes back to private messages.
 */

export type ActivityRow = {
    id: number; userId: string | null; content: Buffer | Uint8Array; createdAt: Date; replyID: number | null;
    edited: boolean; reactions: {emoji: string; userID: string}[];
};

export type ActivityDeps = Pick<BotBridgeDeps,
    'permanence' | 'receptionNotice' | 'findOpenTicketByUser' | 'createTicket' | 'setActivityMode' | 'countWaiting' | 'close' | 'notify'
    | 'findMessage' | 'reactionsOf' | 'addReaction' | 'removeReaction'> & {
    applicationId: () => Promise<string | null>;
    clientSecret: (applicationId: string) => Promise<string | null>;
    exchange: typeof exchangeActivityCode;
    messages: (ticket: BotTicket) => Promise<ActivityRow[]>;
    /** The volunteers' messages the person just read in the Activity: nothing left for the bot to tell. */
    markRead: (ticket: BotTicket) => Promise<void>;
    saveMessage: (ticket: BotTicket, content: string, replyID: number | null) => Promise<{id: number; createdAt: Date}>;
    /** The person's own message, rewritten or taken back (its reactions with it), as in Solar's chat. */
    editMessage: (id: number, content: string) => Promise<void>;
    deleteMessage: (id: number) => Promise<void>;
    /** The account the person's reactions are stored under, as for the bot's: the bot's (`bot_…`). */
    reactionAccount: () => Promise<string | null>;
    ticketState: (ticket: BotTicket) => Promise<{statusName: string; voice: boolean} | null>;
    /** The public page of the écoute's call (as the bot's link): opened outside Discord, which allows no microphone. */
    callLink: (channelId: string) => {url: string; expiresAt: number};
    notifyBots: (event: string, data: unknown) => Promise<void>;
};

const OWN_MESSAGES_TTL_MS = 12 * 60 * 60_000;

export const defaultActivityDeps: ActivityDeps = {
    ...defaultBotBridgeDeps,
    applicationId: async () => (await readSetup().catch(() => ({stored: null}))).stored?.applicationId ?? (process.env.DISCORD_CLIENT_ID?.trim() || null),
    clientSecret: readClientSecret,
    exchange: exchangeActivityCode,
    messages: (ticket) => prisma.message.findMany({
        where: {channelId: ticket.channelId, internal: false},
        orderBy: {createdAt: 'desc'},
        take: 100,
        select: {id: true, userId: true, content: true, createdAt: true, replyID: true, edited: true, reactions: {select: {emoji: true, userID: true}}},
    }),
    markRead: async (ticket) => {
        await prisma.message.updateMany({
            where: {channelId: ticket.channelId, userId: {not: null}, relayedAt: null, relayFailed: false, internal: false},
            data: {relayedAt: new Date()},
        });
    },
    saveMessage: (ticket, content, replyID) => prisma.message.create({
        data: {userId: null, channelId: ticket.channelId, ticketId: ticket.ticketId, content: Buffer.from(content, 'utf8'), createdAt: new Date(), replyID},
        select: {id: true, createdAt: true},
    }),
    editMessage: async (id, content) => {
        await prisma.message.update({where: {id}, data: {content: Buffer.from(content, 'utf8'), edited: true}});
    },
    deleteMessage: async (id) => {
        await prisma.$transaction([
            prisma.reaction.deleteMany({where: {messageID: id}}),
            prisma.message.delete({where: {id}}),
        ]);
    },
    reactionAccount: async () => (await findBotAccount())?.id ?? null,
    ticketState: (ticket) => prisma.ticket.findUnique({where: {id: ticket.ticketId}, select: {statusName: true, voice: true}}),
    callLink: (channelId) => {
        const token = issueVoiceToken(process.env.WS_GUEST_SECRET!, channelId);
        return {url: voiceLink(APP_URL, token), expiresAt: token.exp};
    },
    notifyBots: async (event, data) => {
        await broadcast(null, event, data, {audience: 'bots'});
    },
};

const reference = (t: BotTicket) => String(t.ticketId).padStart(5, '0');

export async function registerDiscordActivityRoutes(app: FastifyInstance, deps: ActivityDeps = defaultActivityDeps) {
    function sessionOf(req: FastifyRequest, reply: FastifyReply): string | null {
        const discordUserId = verifyActivitySession(req.headers[SESSION_HEADER]);
        if (!discordUserId) reply.status(401).send({error: 'session_expired'});
        return discordUserId;
    }

    async function availability() {
        const status = await deps.permanence();
        const notice = noticeFor(status, status.open ? '' : await deps.receptionNotice());
        return notice ? {...status, notice} : status;
    }

    /** What the page shows: the écoute in progress (with its realtime access), or whether one can be opened. */
    async function state(discordUserId: string) {
        const ticket = await deps.findOpenTicketByUser(discordUserId);
        if (!ticket) return {ticket: null, availability: await availability()};
        const row = await deps.ticketState(ticket);
        const uid = activityGuestUid(ticket.ticketId);
        const exp = Date.now() + OWN_MESSAGES_TTL_MS;
        return {
            ticket: {
                reference: reference(ticket),
                status: row?.statusName ?? 'waiting',
                voice: !!row?.voice,
                activity: ticket.activity,
                realtime: {channelId: ticket.channelId, uid, exp, sig: signWidgetSession(ticket.channelId, uid, exp)},
            },
            availability: null,
        };
    }

    // The page's OAuth code (discordSdk.commands.authorize): the access token for the SDK, and Solar's session
    app.post('/v1/discord-activity/token', limitPerMinute(20), async (req, reply) => {
        const parsed = z.object({code: z.string().min(10).max(200)}).safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({error: 'invalid_body'});
        const applicationId = await deps.applicationId();
        const clientSecret = applicationId ? await deps.clientSecret(applicationId) : null;
        if (!applicationId || !clientSecret) return reply.status(503).send({error: 'not_configured'});
        try {
            const {accessToken, discordUserId} = await deps.exchange(parsed.data.code, {applicationId, clientSecret});
            return reply.send({access_token: accessToken, session: issueActivitySession(discordUserId)});
        } catch (e) {
            const code = e instanceof ActivityAuthError ? e.code : 'unavailable';
            return reply.status(code === 'invalid_code' ? 401 : 503).send({error: code});
        }
    });

    app.get('/v1/discord-activity/state', limitPerMinute(60), async (req, reply) => {
        const discordUserId = sessionOf(req, reply);
        if (!discordUserId) return;
        return reply.send(await state(discordUserId));
    });

    // Opening, or taking over in the Activity an écoute opened in private messages
    app.post('/v1/discord-activity/open', limitPerMinute(10), async (req, reply) => {
        const discordUserId = sessionOf(req, reply);
        if (!discordUserId) return;
        const existing = await deps.findOpenTicketByUser(discordUserId);
        if (existing) {
            if (!existing.activity) {
                await deps.setActivityMode(existing, true);
                await deps.notify(existing.channelId, 'discordActivityMode', {channelId: existing.channelId, activity: true});
            }
            return reply.send(await state(discordUserId));
        }
        const status = await deps.permanence();
        if (!status.open) return reply.status(403).send({error: 'permanence_closed', availability: await availability()});
        const ticket = await deps.createTicket(discordUserId, true);
        await deps.notify(null, 'updateRequest', {channelId: ticket.channelId});
        await deps.notify(null, 'ticketOpened', {ticketId: ticket.ticketId, channelId: ticket.channelId});
        // The bot follows it (it tells the person when answers wait)
        await deps.notifyBots('discordActivityOpened', {channelId: ticket.channelId});
        return reply.status(201).send({...await state(discordUserId), waitingAhead: await deps.countWaiting(ticket.ticketId)});
    });

    app.get('/v1/discord-activity/messages', limitPerMinute(120), async (req, reply) => {
        const discordUserId = sessionOf(req, reply);
        if (!discordUserId) return;
        const ticket = await deps.findOpenTicketByUser(discordUserId);
        if (!ticket) return reply.status(404).send({error: 'no_ticket'});
        const rows = (await deps.messages(ticket)).reverse();
        // Read here: the bot no longer has anything to tell about them
        if (ticket.activity) await deps.markRead(ticket);
        const account = await deps.reactionAccount();
        const text = (m: ActivityRow) => neutralizeHtml(Buffer.from(m.content).toString('utf8'));
        const byId = new Map(rows.map(m => [m.id, m]));
        return reply.send({
            messages: rows.map(m => {
                const answered = m.replyID !== null ? byId.get(m.replyID) : undefined;
                const emojis = new Map<string, {emoji: string; count: number; mine: boolean}>();
                for (const r of m.reactions) {
                    const entry = emojis.get(r.emoji) ?? {emoji: r.emoji, count: 0, mine: false};
                    entry.count++;
                    if (r.userID === account) entry.mine = true;
                    emojis.set(r.emoji, entry);
                }
                return {
                    id: m.id,
                    // The person's own messages have no Solar author; volunteers stay anonymous
                    mine: m.userId === null,
                    content: text(m),
                    timestamp: m.createdAt.getTime(),
                    edited: m.edited,
                    replyTo: answered ? {id: answered.id, mine: answered.userId === null, content: text(answered).slice(0, 160)} : null,
                    reactions: [...emojis.values()],
                };
            }),
        });
    });

    // The person reacts to a message of their écoute (or takes the reaction back)
    app.post('/v1/discord-activity/reactions', {...limitPerMinute(60), bodyLimit: 1024}, async (req, reply) => {
        const discordUserId = sessionOf(req, reply);
        if (!discordUserId) return;
        const parsed = z.object({
            messageId: z.number().int().positive(),
            emoji: z.string().min(1).max(32).regex(/^[^\s<>:]+$/u),
            added: z.boolean(),
        }).safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({error: 'invalid_body'});
        const ticket = await deps.findOpenTicketByUser(discordUserId);
        if (!ticket) return reply.status(409).send({error: 'ticket_closed'});
        const message = await deps.findMessage(parsed.data.messageId);
        if (!message || message.channelId !== ticket.channelId) return reply.status(404).send({error: 'unknown_message'});
        const account = await deps.reactionAccount();
        if (!account) return reply.status(503).send({error: 'not_configured'});
        const {emoji, added} = parsed.data;
        const existing = (await deps.reactionsOf(message.id)).find(r => r.userID === account && r.emoji === emoji);
        if (added && !existing) {
            const reaction = await deps.addReaction(message.id, account, emoji);
            await deps.notify(ticket.channelId, 'reactionAdd', {messageID: message.id, reaction});
        } else if (!added && existing) {
            await deps.removeReaction(existing.id);
            await deps.notify(ticket.channelId, 'reactionRemove', {messageID: message.id, reactionID: existing.id});
        }
        return reply.send({success: true});
    });

    app.post('/v1/discord-activity/messages', {...limitPerMinute(30), bodyLimit: 16 * 1024}, async (req, reply) => {
        const discordUserId = sessionOf(req, reply);
        if (!discordUserId) return;
        const parsed = z.object({
            content: z.string().trim().min(1).max(2000),
            replyTo: z.number().int().positive().nullish(),
        }).safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({error: 'invalid_body'});
        const ticket = await deps.findOpenTicketByUser(discordUserId);
        if (!ticket) return reply.status(409).send({error: 'ticket_closed'});
        const content = neutralizeHtml(parsed.data.content);
        // Only a message of this écoute can be answered
        const answered = parsed.data.replyTo ? await deps.findMessage(parsed.data.replyTo) : null;
        const replyID = answered && answered.channelId === ticket.channelId ? answered.id : null;
        const saved = await deps.saveMessage(ticket, content, replyID);
        // Same shape as the bot's and the widget's: volunteers see « Utilisateur »
        await deps.notify(ticket.channelId, 'message', {
            id: saved.id,
            author: {id: 'guest', image: null, name: 'Utilisateur', role: null},
            content,
            timestamp: saved.createdAt.getTime(),
            channel: {id: ticket.channelId},
            reactions: [],
            replyID,
        });
        return reply.status(201).send({message: {id: saved.id, mine: true, content, timestamp: saved.createdAt.getTime(), replyTo: null, reactions: []}});
    });

    /** One of the person's own messages in their écoute still open, or why not. */
    async function ownMessage(req: FastifyRequest, reply: FastifyReply) {
        const discordUserId = sessionOf(req, reply);
        if (!discordUserId) return null;
        const id = Number((req.params as {id?: string}).id);
        if (!Number.isInteger(id) || id <= 0) return void reply.status(400).send({error: 'invalid_id'}), null;
        const ticket = await deps.findOpenTicketByUser(discordUserId);
        if (!ticket) return void reply.status(409).send({error: 'ticket_closed'}), null;
        const message = await deps.findMessage(id);
        // Only what the person wrote: never a volunteer's message
        if (!message || message.channelId !== ticket.channelId || message.userId !== null) {
            return void reply.status(404).send({error: 'unknown_message'}), null;
        }
        return {ticket, id};
    }

    app.put('/v1/discord-activity/messages/:id', {...limitPerMinute(30), bodyLimit: 16 * 1024}, async (req, reply) => {
        const parsed = z.object({content: z.string().trim().min(1).max(2000)}).safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({error: 'invalid_body'});
        const own = await ownMessage(req, reply);
        if (!own) return;
        const content = neutralizeHtml(parsed.data.content);
        await deps.editMessage(own.id, content);
        // As Solar's chat says it: the volunteer sees the new text, marked as edited
        await deps.notify(own.ticket.channelId, 'messageEdit', {messageID: own.id, content, edited: true});
        return reply.send({success: true, content});
    });

    app.delete('/v1/discord-activity/messages/:id', limitPerMinute(30), async (req, reply) => {
        const own = await ownMessage(req, reply);
        if (!own) return;
        await deps.deleteMessage(own.id);
        await deps.notify(own.ticket.channelId, 'messageDelete', {messageID: own.id});
        return reply.send({success: true});
    });

    // The volunteer proposed a call: its link, asked when the person presses « Rejoindre l'appel »
    app.post('/v1/discord-activity/call', limitPerMinute(20), async (req, reply) => {
        const discordUserId = sessionOf(req, reply);
        if (!discordUserId) return;
        const ticket = await deps.findOpenTicketByUser(discordUserId);
        if (!ticket) return reply.status(409).send({error: 'ticket_closed'});
        const row = await deps.ticketState(ticket);
        if (!row?.voice) return reply.status(409).send({error: 'no_call'});
        return reply.send(deps.callLink(ticket.channelId));
    });

    app.post('/v1/discord-activity/close', limitPerMinute(10), async (req, reply) => {
        const discordUserId = sessionOf(req, reply);
        if (!discordUserId) return;
        const ticket = await deps.findOpenTicketByUser(discordUserId);
        if (!ticket) return reply.status(404).send({error: 'no_ticket'});
        await deps.close(ticket);
        return reply.send({success: true});
    });
}
