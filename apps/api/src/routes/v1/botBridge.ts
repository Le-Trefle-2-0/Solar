import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import {z} from 'zod';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {getUserPermissions, hasPermission} from '../../lib/permissions.js';
import {isBotAccount} from '../../lib/accountStanding.js';
import {broadcast} from '../../lib/broadcast.js';
import {pushTicketMessage, pushTicketOpened} from '../../lib/push.js';
import {copyDiscordAttachments, linkAttachments} from '../../lib/attachments.js';
import {recordBotReport} from '../../lib/botHealth.js';
import {neutralizeHtml} from '../../lib/sanitize.js';
import {getPermanenceStatus, type PermanenceStatus} from '../../lib/permanenceStatus.js';
import {closeTicket} from '../../lib/ticketClosing.js';
import {noticeFor, readReceptionNotice} from '../../lib/receptionNotice.js';
import {
    isOpeningPublishRequested,
    openingMessagePublished,
    readDiscordBotSettings,
    type DiscordBotSettings,
} from '../../lib/discordBotSettings.js';

/**
 * What the Discord bot (apps/bot) exchanges with Solar (#293). Only the bot account (API key of
 * a `bot_` user holding tickets.open) may call these routes.
 *
 * The bot keeps no database: open écoutes and the Discord user behind each of them are read
 * here, so it picks up where it left off after a restart. The Discord id stays in clear only
 * while the écoute is open (it is pseudonymised on closing). Volunteers' messages are delivered
 * at least once: the bot asks for those not delivered yet and marks each one once sent.
 */

const OPEN = ['waiting', 'started'];
const DISCORD_ID = /^\d{15,22}$/;

/** `activity`: the person follows the écoute in the Discord Activity (Solar's page inside Discord):
 * the bot then sends them a notice without the message, not the message itself. */
export type BotTicket = {ticketId: number; channelId: string; discordUserId: string; createdAt: Date; activity: boolean};

export interface BotBridgeDeps {
    authenticate: (req: FastifyRequest) => Promise<string | null | undefined>;
    getPermissions: (userId: string) => Promise<string[]>;
    permanence: () => Promise<PermanenceStatus>;
    /** The information message for Discord while reception is paused or closed early. */
    receptionNotice: () => Promise<string>;
    /** Channels and message set in Solar's settings page (null: the bot's .env value). */
    discordSettings: () => Promise<DiscordBotSettings>;
    /** "Publier un nouveau message" was chosen in the set-up. */
    publishRequested: () => Promise<boolean>;
    /** The bot posted that message: it becomes the opening message. */
    openingMessagePublished: (messageId: string) => Promise<void>;
    /** Open écoutes that came from Discord. */
    activeTickets: () => Promise<BotTicket[]>;
    findOpenTicketByChannel: (channelId: string) => Promise<BotTicket | null>;
    findOpenTicketByUser: (discordUserId: string) => Promise<BotTicket | null>;
    createTicket: (discordUserId: string, activity?: boolean) => Promise<BotTicket>;
    /** The écoute followed in the Discord Activity (true) or in private messages (false). */
    setActivityMode: (ticket: BotTicket, activity: boolean) => Promise<BotTicket>;
    /** Other écoutes waiting for a volunteer. */
    countWaiting: (exceptTicketId: number) => Promise<number>;
    /** Stores the user's message once per Discord message; returns null if already stored. */
    saveUserMessage: (ticket: BotTicket, discordMessageId: string, content: string, replyID: number | null) => Promise<{id: number; createdAt: Date} | null>;
    /** Volunteers' messages not delivered yet, with the Discord message they answer (if any). */
    pendingMessages: (ticket: BotTicket) => Promise<{id: number; content: string; createdAt: Date; replyToDiscordId: string | null}[]>;
    findMessage: (id: number) => Promise<{id: number; channelId: string; userId: string | null; discordID: string | null} | null>;
    /** The écoute's message that is this Discord message (the user's, or a delivered volunteer one). */
    findByDiscordId: (channelId: string, discordMessageId: string) => Promise<{id: number} | null>;
    /** Delivered (with the Discord message it became) or undeliverable. */
    markRelayed: (id: number, failed: boolean, discordMessageId: string | null) => Promise<void>;
    reactionsOf: (messageId: number) => Promise<{id: string; emoji: string; userID: string}[]>;
    /** The person changed or deleted one of their private messages (#76): their message in Solar follows. */
    editUserMessage?: (messageId: number, content: string) => Promise<void>;
    deleteUserMessage?: (messageId: number) => Promise<void>;
    /** The person's own message of the écoute (never a volunteer's) that is this Discord message. */
    findUserMessage?: (channelId: string, discordMessageId: string) => Promise<{id: number} | null>;
    addReaction: (messageId: number, userId: string, emoji: string) => Promise<{id: string; emoji: string; userID: string; messageID: number}>;
    removeReaction: (reactionId: string) => Promise<void>;
    close: (ticket: BotTicket) => Promise<void>;
    /** Copies the images the user sent into Solar (lib/attachments.ts); attaches them to their message */
    copyAttachments?: typeof copyDiscordAttachments;
    recordHealth?: typeof recordBotReport;
    linkAttachments?: typeof linkAttachments;
    /** Deletes an écoute nobody wrote in (the user's private messages were closed). False if it has messages. */
    withdraw: (ticket: BotTicket) => Promise<boolean>;
    notify: (room: string | null, event: string, data: unknown) => Promise<void>;
}

const isActivity = (metadata: unknown) =>
    !!metadata && typeof metadata === 'object' && (metadata as {discordActivity?: unknown}).discordActivity === true;

const toBotTicket = (t: {id: number; channelId: string | null; discordUserID: string; createdAt: Date; metadata?: unknown}): BotTicket =>
    ({ticketId: t.id, channelId: t.channelId!, discordUserId: t.discordUserID, createdAt: t.createdAt, activity: isActivity(t.metadata)});

const openDiscordTicket = {source: 'discord', statusName: {in: OPEN}, channelId: {not: null}} as const;

export const defaultBotBridgeDeps: BotBridgeDeps = {
    authenticate,
    getPermissions: getUserPermissions,
    permanence: () => getPermanenceStatus(),
    receptionNotice: readReceptionNotice,
    discordSettings: readDiscordBotSettings,
    publishRequested: isOpeningPublishRequested,
    openingMessagePublished,
    activeTickets: async () => (await prisma.ticket.findMany({where: openDiscordTicket, orderBy: {id: 'asc'}})).map(toBotTicket),
    findOpenTicketByChannel: async (channelId) => {
        const t = await prisma.ticket.findFirst({where: {...openDiscordTicket, channelId}});
        return t ? toBotTicket(t) : null;
    },
    findOpenTicketByUser: async (discordUserId) => {
        const t = await prisma.ticket.findFirst({where: {...openDiscordTicket, discordUserID: discordUserId}});
        return t ? toBotTicket(t) : null;
    },
    createTicket: async (discordUserId, activity = false) => {
        const status = await prisma.ticketStatus.findUnique({where: {name: 'waiting'}});
        if (!status) throw new Error('status_missing');
        return prisma.$transaction(async (tx) => {
            const now = new Date();
            const ticket = await tx.ticket.create({
                data: {
                    discordUserID: discordUserId, source: 'discord', metadata: activity ? {discordActivity: true} : {}, createdAt: now, updatedAt: now,
                    statusName: status.name, statusLabel: status.label,
                },
            });
            const channel = await tx.channel.create({data: {name: `Ticket-${String(ticket.id).padStart(5, '0')}`}});
            const updated = await tx.ticket.update({
                where: {id: ticket.id},
                data: {channelId: channel.id, channelName: channel.name, updatedAt: now},
            });
            return toBotTicket(updated);
        });
    },
    setActivityMode: async (ticket, activity) => {
        const row = await prisma.ticket.findUnique({where: {id: ticket.ticketId}, select: {metadata: true}});
        const metadata = row?.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata) ? row.metadata : {};
        const updated = await prisma.ticket.update({
            where: {id: ticket.ticketId},
            data: {metadata: {...metadata, discordActivity: activity}, updatedAt: new Date()},
        });
        return toBotTicket(updated);
    },
    countWaiting: (exceptTicketId) => prisma.ticket.count({where: {statusName: 'waiting', id: {not: exceptTicketId}}}),
    saveUserMessage: async (ticket, discordMessageId, content, replyID) => {
        // Same Discord message sent twice (bot restart, retry): stored once (#297)
        const existing = await prisma.message.findFirst({where: {channelId: ticket.channelId, discordID: discordMessageId}, select: {id: true}});
        if (existing) return null;
        return prisma.message.create({
            data: {
                userId: null, channelId: ticket.channelId, ticketId: ticket.ticketId,
                content: Buffer.from(content, 'utf8'), discordID: discordMessageId, createdAt: new Date(), replyID,
            },
            select: {id: true, createdAt: true},
        });
    },
    pendingMessages: async (ticket) => {
        const rows = await prisma.message.findMany({
            where: {
                channelId: ticket.channelId, userId: {not: null}, relayedAt: null, relayFailed: false, internal: false,
                createdAt: {gte: ticket.createdAt},
            },
            orderBy: {id: 'asc'},
            take: 50,
            select: {id: true, content: true, createdAt: true, replyID: true},
        });
        // Replies: the Discord message of the answered one, so it shows as a reply there too
        const replyIds = [...new Set(rows.map(r => r.replyID).filter((id): id is number => id !== null))];
        const answered = replyIds.length
            ? await prisma.message.findMany({where: {id: {in: replyIds}, channelId: ticket.channelId}, select: {id: true, discordID: true}})
            : [];
        const discordIdOf = new Map(answered.map(m => [m.id, m.discordID]));
        return rows.map(r => ({
            id: r.id,
            createdAt: r.createdAt,
            content: Buffer.from(r.content).toString('utf8'),
            replyToDiscordId: (r.replyID !== null && discordIdOf.get(r.replyID)) || null,
        }));
    },
    findMessage: (id) => prisma.message.findUnique({where: {id}, select: {id: true, channelId: true, userId: true, discordID: true}}),
    findByDiscordId: (channelId, discordMessageId) =>
        prisma.message.findFirst({where: {channelId, discordID: discordMessageId}, select: {id: true}}),
    markRelayed: async (id, failed, discordMessageId) => {
        await prisma.message.update({
            where: {id},
            data: failed ? {relayFailed: true} : {relayedAt: new Date(), ...(discordMessageId ? {discordID: discordMessageId} : {})},
        });
    },
    reactionsOf: (messageId) => prisma.reaction.findMany({where: {messageID: messageId}, select: {id: true, emoji: true, userID: true}}),
    addReaction: (messageId, userId, emoji) => prisma.reaction.create({data: {messageID: messageId, userID: userId, emoji}}),
    removeReaction: async (reactionId) => {
        await prisma.reaction.deleteMany({where: {id: reactionId}});
    },
    close: async (ticket) => {
        const row = await prisma.ticket.findUnique({where: {id: ticket.ticketId}});
        if (row) await closeTicket(row, 'user');
    },
    withdraw: async (ticket) => {
        if (await prisma.message.count({where: {channelId: ticket.channelId}})) return false;
        await prisma.$transaction([
            prisma.ticket.delete({where: {id: ticket.ticketId}}),
            prisma.channel.delete({where: {id: ticket.channelId}}),
        ]);
        return true;
    },
    notify: async (room, event, data) => {
        await broadcast(room, event, data);
        // The phones too: the user's messages, and a new écoute waiting
        if (event === 'message' && room) pushTicketMessage(room, null);
        if (event === 'ticketOpened') {
            const opened = data as {ticketId?: number; channelId?: string};
            if (opened?.channelId) pushTicketOpened(opened.ticketId, opened.channelId);
        }
    },
};

export async function registerBotBridgeRoutes(app: FastifyInstance, deps: BotBridgeDeps = defaultBotBridgeDeps) {
    /** Only the bot account, with its API key. */
    async function requireBot(req: FastifyRequest, reply: FastifyReply): Promise<string | null> {
        const userId = await deps.authenticate(req);
        if (!userId) {
            reply.status(401).send({error: 'unauthorized'});
            return null;
        }
        if (!isBotAccount(userId) || !hasPermission(await deps.getPermissions(userId), 'tickets.open')) {
            reply.status(403).send({error: 'forbidden'});
            return null;
        }
        return userId;
    }

    const publicTicket = (t: BotTicket) => ({ticketId: t.ticketId, channelId: t.channelId, reference: String(t.ticketId).padStart(5, '0')});

    async function openTicketOf(req: FastifyRequest, reply: FastifyReply) {
        const {channelId} = req.params as {channelId: string};
        const ticket = typeof channelId === 'string' && channelId.length <= 64 ? await deps.findOpenTicketByChannel(channelId) : null;
        if (!ticket) reply.status(404).send({error: 'ticket_closed'});
        return ticket;
    }

    /** The status, with the information message to show when reception is paused or closed early. */
    async function permanenceWithNotice() {
        const status = await deps.permanence();
        const notice = noticeFor(status, status.open ? '' : await deps.receptionNotice());
        return {status, notice};
    }

    app.get('/v1/bot/permanence', async (req, reply) => {
        if (!await requireBot(req, reply)) return;
        const {status, notice} = await permanenceWithNotice();
        return reply.send(notice ? {...status, notice} : status);
    });

    app.get('/v1/bot/settings', async (req, reply) => {
        if (!await requireBot(req, reply)) return;
        return reply.send({discord: await deps.discordSettings(), publishOpeningMessage: await deps.publishRequested()});
    });

    app.post('/v1/bot/settings/opening-message', async (req, reply) => {
        if (!await requireBot(req, reply)) return;
        const messageId = (req.body as {messageId?: unknown} | undefined)?.messageId;
        if (typeof messageId !== 'string' || !DISCORD_ID.test(messageId)) return reply.status(400).send({error: 'invalid_body'});
        await deps.openingMessagePublished(messageId);
        return reply.send({success: true});
    });

    app.get('/v1/bot/tickets/active', async (req, reply) => {
        if (!await requireBot(req, reply)) return;
        const tickets = await deps.activeTickets();
        return reply.send({tickets: tickets.map(t => ({...publicTicket(t), discordUserId: t.discordUserId, activity: t.activity}))});
    });

    // Opening an écoute from Discord (#296, #300): one per person, only during a permanence
    app.post('/v1/bot/tickets', async (req, reply) => {
        if (!await requireBot(req, reply)) return;
        const parsed = z.object({discordUserId: z.string().regex(DISCORD_ID)}).safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({error: 'invalid_body'});
        const {discordUserId} = parsed.data;

        const existing = await deps.findOpenTicketByUser(discordUserId);
        if (existing) return reply.status(409).send({error: 'already_open', ticket: publicTicket(existing)});

        const {status: permanence, notice} = await permanenceWithNotice();
        if (!permanence.open) {
            return reply.status(403).send({error: 'permanence_closed', nextOpening: permanence.nextOpening, ...(notice ? {notice} : {})});
        }

        // Followed in the Activity from the start: no volunteer message ever goes to Discord
        const ticket = await deps.createTicket(discordUserId, true);
        await deps.notify(null, 'updateRequest', {channelId: ticket.channelId});
        // A new écoute waits for a volunteer: the desktop app tells those who may assign it
        await deps.notify(null, 'ticketOpened', {ticketId: ticket.ticketId, channelId: ticket.channelId});
        return reply.status(201).send({ticket: publicTicket(ticket), waitingAhead: await deps.countWaiting(ticket.ticketId)});
    });

    // The bot's connection to Discord, every minute and when it changes (#305): an outage is e-mailed
    app.post('/v1/bot/health', {bodyLimit: 1024}, async (req, reply) => {
        if (!await requireBot(req, reply)) return;
        const parsed = z.object({discord: z.enum(['ready', 'reconnecting']), ping: z.number().int().min(-1).max(600_000).nullish()}).safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({error: 'invalid_body'});
        await (deps.recordHealth ?? recordBotReport)({discord: parsed.data.discord, ping: parsed.data.ping ?? null});
        return reply.send({ok: true});
    });

    // The user's message, from their DMs to the écoute (#297)
    app.post('/v1/bot/tickets/:channelId/messages', {bodyLimit: 16 * 1024}, async (req, reply) => {
        if (!await requireBot(req, reply)) return;
        const parsed = z.object({
            discordMessageId: z.string().regex(DISCORD_ID),
            // Empty when the message only carries images
            content: z.string().trim().max(2000),
            /** The Discord message the user answered (Discord "Répondre"). */
            replyToDiscordId: z.string().regex(DISCORD_ID).nullish(),
            /** The files the user sent, on Discord's own addresses (#301): images are checked and copied */
            attachments: z.array(z.object({url: z.string().url().max(2000), name: z.string().max(255).nullish()})).max(10).optional(),
        }).safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({error: 'invalid_body'});
        const ticket = await openTicketOf(req, reply);
        if (!ticket) return;

        const content = neutralizeHtml(parsed.data.content);
        // Already stored (the bot retried): nothing copied a second time
        if (await deps.findByDiscordId(ticket.channelId, parsed.data.discordMessageId)) return reply.send({duplicate: true});
        // Images only (checked from their bytes, re-encoded without their metadata); anything
        // else is refused and the bot tells the user: a link to it would show the volunteer a
        // file nobody checked
        const copied = parsed.data.attachments?.length
            ? await (deps.copyAttachments ?? copyDiscordAttachments)(parsed.data.attachments)
            : {ids: [], links: [], refused: []};
        const refused = copied.refused.map(r => ({name: r.name, reason: r.reason}));
        if (!content && !copied.ids.length) return reply.status(422).send({error: 'nothing_to_send', refused});
        // A reply to a message Solar does not know (sent before the écoute) is a plain message
        const answered = parsed.data.replyToDiscordId ? await deps.findByDiscordId(ticket.channelId, parsed.data.replyToDiscordId) : null;
        const replyID = answered?.id ?? null;
        const saved = await deps.saveUserMessage(ticket, parsed.data.discordMessageId, content, replyID);
        if (!saved) return reply.send({duplicate: true});
        const attachments = await (deps.linkAttachments ?? linkAttachments)(copied.ids, saved.id);
        // Same shape as the widget's visitor messages
        await deps.notify(ticket.channelId, 'message', {
            id: saved.id,
            author: {id: 'guest', image: null, name: 'Utilisateur', role: null},
            content,
            timestamp: saved.createdAt.getTime(),
            channel: {id: ticket.channelId},
            reactions: [],
            replyID,
            attachments,
        });
        return reply.status(201).send({id: saved.id, refused});
    });

    // The person edited or deleted one of their private messages (#76). Only their own messages
    // of the écoute: a volunteer's is changed from Solar.
    app.post('/v1/bot/tickets/:channelId/messages/:discordMessageId/:change', {bodyLimit: 16 * 1024}, async (req, reply) => {
        if (!await requireBot(req, reply)) return;
        const {discordMessageId, change} = req.params as {discordMessageId: string; change: string};
        if (!DISCORD_ID.test(discordMessageId) || !['edit', 'delete'].includes(change)) return reply.status(404).send({error: 'not_found'});
        const content = change === 'edit' ? z.object({content: z.string().trim().min(1).max(2000)}).safeParse(req.body ?? {}) : null;
        if (content && !content.success) return reply.status(400).send({error: 'invalid_body'});
        const ticket = await openTicketOf(req, reply);
        if (!ticket) return;
        const message = await (deps.findUserMessage ?? findUserMessage)(ticket.channelId, discordMessageId);
        if (!message) return reply.status(404).send({error: 'unknown_message'});
        if (content) {
            const text = neutralizeHtml(content.data!.content);
            await (deps.editUserMessage ?? editUserMessage)(message.id, text);
            await deps.notify(ticket.channelId, 'messageEdit', {messageID: message.id, content: text, edited: true});
        } else {
            await (deps.deleteUserMessage ?? deleteUserMessage)(message.id);
            await deps.notify(ticket.channelId, 'messageDelete', {messageID: message.id});
        }
        return reply.send({success: true});
    });

    // Volunteers' messages not delivered yet, oldest first (#298)
    app.get('/v1/bot/tickets/:channelId/pending', async (req, reply) => {
        if (!await requireBot(req, reply)) return;
        const ticket = await openTicketOf(req, reply);
        if (!ticket) return;
        const messages = await deps.pendingMessages(ticket);
        return reply.send({
            messages: messages.map(m => ({id: m.id, content: m.content, timestamp: m.createdAt.getTime(), replyToDiscordId: m.replyToDiscordId})),
        });
    });

    for (const [suffix, failed] of [['relayed', false], ['undelivered', true]] as const) {
        app.post(`/v1/bot/messages/:id/${suffix}`, async (req, reply) => {
            if (!await requireBot(req, reply)) return;
            const id = Number((req.params as {id: string}).id);
            const message = Number.isInteger(id) && id > 0 ? await deps.findMessage(id) : null;
            // Only volunteers' messages of an écoute still open on Discord
            if (!message || !message.userId || !(await deps.findOpenTicketByChannel(message.channelId))) {
                return reply.status(404).send({error: 'not_found'});
            }
            const discordMessageId = (req.body as {discordMessageId?: unknown} | undefined)?.discordMessageId;
            await deps.markRelayed(id, failed, !failed && typeof discordMessageId === 'string' && DISCORD_ID.test(discordMessageId) ? discordMessageId : null);
            // Shown in Solar next to the message (#298)
            if (failed) await deps.notify(message.channelId, 'messageUndelivered', {id, channelId: message.channelId});
            return reply.send({success: true});
        });
    }

    // The user reacted (or took back a reaction) on Discord, on their message or a volunteer's.
    // Stored under the bot account, which stands for the Discord user in Solar.
    app.post('/v1/bot/tickets/:channelId/reactions', async (req, reply) => {
        const botId = await requireBot(req, reply);
        if (!botId) return;
        const parsed = z.object({
            discordMessageId: z.string().regex(DISCORD_ID),
            // Unicode emojis only: Discord server emojis (<:name:id>) do not exist in Solar
            emoji: z.string().min(1).max(32).regex(/^[^\s<>:]+$/u),
            added: z.boolean(),
        }).safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({error: 'invalid_body'});
        const ticket = await openTicketOf(req, reply);
        if (!ticket) return;
        const message = await deps.findByDiscordId(ticket.channelId, parsed.data.discordMessageId);
        if (!message) return reply.status(404).send({error: 'unknown_message'});

        const {emoji, added} = parsed.data;
        const existing = (await deps.reactionsOf(message.id)).find(r => r.userID === botId && r.emoji === emoji);
        if (added && !existing) {
            const reaction = await deps.addReaction(message.id, botId, emoji);
            await deps.notify(ticket.channelId, 'reactionAdd', {messageID: message.id, reaction});
        } else if (!added && existing) {
            await deps.removeReaction(existing.id);
            await deps.notify(ticket.channelId, 'reactionRemove', {messageID: message.id, reactionID: existing.id});
        }
        return reply.send({success: true});
    });

    // Volunteers' reactions on a message, shown on Discord as the bot's reactions
    app.get('/v1/bot/messages/:id/reactions', async (req, reply) => {
        const botId = await requireBot(req, reply);
        if (!botId) return;
        const id = Number((req.params as {id: string}).id);
        const message = Number.isInteger(id) && id > 0 ? await deps.findMessage(id) : null;
        if (!message || !(await deps.findOpenTicketByChannel(message.channelId))) return reply.status(404).send({error: 'not_found'});
        const emojis = [...new Set((await deps.reactionsOf(id)).filter(r => r.userID !== botId).map(r => r.emoji))];
        return reply.send({channelId: message.channelId, discordMessageId: message.discordID, emojis});
    });

    // The user closed the écoute from Discord (#299). `withdraw`: the écoute could not start
    // (private messages closed) and is removed if nobody wrote in it.
    app.post('/v1/bot/tickets/:channelId/close', async (req, reply) => {
        if (!await requireBot(req, reply)) return;
        const ticket = await openTicketOf(req, reply);
        if (!ticket) return;
        if ((req.body as {withdraw?: unknown} | undefined)?.withdraw === true && await deps.withdraw(ticket)) {
            await deps.notify(null, 'updateRequest', {channelId: ticket.channelId});
            return reply.send({success: true, withdrawn: true});
        }
        await deps.close(ticket);
        return reply.send({success: true});
    });
}

const findUserMessage = (channelId: string, discordMessageId: string) =>
    prisma.message.findFirst({where: {channelId, discordID: discordMessageId, userId: null, internal: false}, select: {id: true}});

const editUserMessage = async (id: number, content: string) => {
    await prisma.message.update({where: {id}, data: {content: Buffer.from(content, 'utf8'), edited: true}});
};

// Its images lose their message and are erased with the other unsent uploads (attachments.ts)
const deleteUserMessage = async (id: number) => {
    await prisma.$transaction([prisma.reaction.deleteMany({where: {messageID: id}}), prisma.message.delete({where: {id}})]);
};
