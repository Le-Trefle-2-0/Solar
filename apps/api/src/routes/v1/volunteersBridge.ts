import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import {z} from 'zod';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {getActor, getUserPermissions, hasPermission} from '../../lib/permissions.js';
import {isBotAccount} from '../../lib/accountStanding.js';
import {broadcast} from '../../lib/broadcast.js';
import {neutralizeHtml} from '../../lib/sanitize.js';
import {VOLUNTEERS_CHANNEL_ID} from '../../lib/channelAccess.js';
import {copyDiscordAttachments, linkAttachments} from '../../lib/attachments.js';
import {recordMentions} from '../../lib/mentions.js';
import {bridgeActive, bridgeSchema, readBridge, writeBridge} from '../../lib/volunteersBridge.js';
import {readSetup} from '../../lib/discordBotCredentials.js';
import {discordClient, DiscordSetupError, ensureWebhook, listChannels} from '../../lib/discordSetup.js';

/**
 * The volunteers' chat bridged with Discord (lib/volunteersBridge.ts): its settings, for those who
 * manage Solar's settings, and the bot's side (which channel to read, and what it read there).
 */
export async function registerVolunteersBridgeRoutes(app: FastifyInstance) {
    async function settingsManager(req: FastifyRequest, reply: FastifyReply) {
        const userId = await authenticate(req);
        const actor = userId ? await getActor(userId) : null;
        if (!actor) return void reply.status(401).send('unauthorized');
        if (!hasPermission(actor.permissions, 'settings.manage')) return void reply.status(403).send('forbidden');
        return actor;
    }

    async function bot(req: FastifyRequest, reply: FastifyReply) {
        const userId = await authenticate(req);
        if (!userId) return void reply.status(401).send({error: 'unauthorized'});
        if (!isBotAccount(userId) || !hasPermission(await getUserPermissions(userId), 'tickets.open')) {
            return void reply.status(403).send({error: 'forbidden'});
        }
        return userId;
    }

    // The webhook's address is a secret: the page only learns whether there is one
    const view = async () => {
        const b = await readBridge();
        const {stored} = await readSetup();
        return {enabled: b.enabled, channelId: b.channelId, active: bridgeActive(b), botReady: !!stored?.guildId};
    };

    app.get('/v1/admin/volunteers-bridge', async (req, reply) => {
        if (!await settingsManager(req, reply)) return;
        return reply.send({success: true, ...await view()});
    });

    app.put('/v1/admin/volunteers-bridge', async (req, reply) => {
        if (!await settingsManager(req, reply)) return;
        const parsed = bridgeSchema.safeParse(req.body);
        if (!parsed.success) return reply.status(400).send({success: false, error: 'invalid', fields: parsed.error.issues.map(i => i.path[0])});
        const current = await readBridge();
        const {enabled, channelId} = parsed.data;
        if (enabled && !channelId) return reply.status(400).send({success: false, error: 'incomplete', message: 'Choisissez le salon'});

        // Turned on: the channel must be one of the bot's server, and the bot makes (or finds
        // again) its webhook there
        let webhookUrl = current.channelId === channelId ? current.webhookUrl : null;
        if (enabled && channelId) {
            const {stored} = await readSetup();
            if (!stored?.guildId) return reply.status(409).send({success: false, error: 'no_bot', message: "Configurez d'abord le bot Discord et son serveur"});
            try {
                const {text} = await listChannels(discordClient(stored.token), stored.guildId);
                if (!text.some(c => c.id === channelId)) return reply.status(400).send({success: false, error: 'unknown_channel', message: "Ce salon n'est pas sur le serveur du bot"});
                webhookUrl = await ensureWebhook(stored.token, channelId, stored.applicationId);
            } catch (e) {
                const message = e instanceof DiscordSetupError ? e.message : 'Discord ne répond pas, réessayez dans un instant';
                return reply.status(502).send({success: false, error: 'discord', message});
            }
        }
        await writeBridge({enabled, channelId, webhookUrl});
        // The bot reads the channel to follow again right away
        await broadcast(null, 'botSettings', {updatedAt: Date.now()}, {audience: 'bots'});
        return reply.send({success: true, ...await view()});
    });

    app.get('/v1/bot/volunteers-bridge', async (req, reply) => {
        if (!await bot(req, reply)) return;
        const b = await readBridge();
        return reply.send({channelId: bridgeActive(b) ? b.channelId : null});
    });

    const discordAttachment = z.object({
        url: z.string().url().max(2000),
        name: z.string().max(255).nullable().optional(),
    });
    const incoming = z.object({
        discordMessageId: z.string().regex(/^\d{15,22}$/),
        discordUserId: z.string().regex(/^\d{15,22}$/),
        name: z.string().trim().min(1).max(80),
        avatarUrl: z.string().url().startsWith('https://cdn.discordapp.com/').max(300).nullable(),
        content: z.string().max(4000),
        replyToDiscordId: z.string().regex(/^\d{15,22}$/).nullable().optional(),
        /** Its images, on Discord's own addresses: copied into Solar (theirs expire) */
        attachments: z.array(discordAttachment).max(10).optional(),
    }).strict();

    // A message written in the Discord channel: posted in the volunteers' chat
    app.post('/v1/bot/volunteers/messages', {bodyLimit: 16 * 1024}, async (req, reply) => {
        if (!await bot(req, reply)) return;
        const parsed = incoming.safeParse(req.body);
        if (!parsed.success) return reply.status(400).send({error: 'invalid'});
        const m = parsed.data;
        if (!bridgeActive(await readBridge())) return reply.status(409).send({error: 'bridge_off'});
        // Already posted (the bot retried)
        if (await prisma.message.findFirst({where: {channelId: VOLUNTEERS_CHANNEL_ID, discordID: m.discordMessageId}, select: {id: true}})) {
            return reply.send({success: true, duplicate: true});
        }

        // Its author's Solar account, when they linked Discord
        const account = await prisma.account.findFirst({where: {providerId: 'discord', accountId: m.discordUserId}, select: {userId: true}});
        const user = account ? await prisma.user.findUnique({
            where: {id: account.userId},
            select: {id: true, name: true, displayUsername: true, image: true, role: true},
        }) : null;
        // A banned, closed or documents-blocked account does not post through Discord either: the
        // API, the realtime and voice services refuse it the same way
        if (user && !await getActor(user.id)) return reply.send({success: true, dropped: true});
        // Images copied into Solar; anything else (or an image that cannot be read) stays a link
        const {ids: attachmentIds, links} = await copyDiscordAttachments(m.attachments ?? []);
        const content = neutralizeHtml([m.content, ...links].filter(Boolean).join('\n').slice(0, 2000));
        if (!content && !attachmentIds.length) return reply.send({success: true, dropped: true});
        const replyID = m.replyToDiscordId
            ? (await prisma.message.findFirst({where: {channelId: VOLUNTEERS_CHANNEL_ID, discordID: m.replyToDiscordId}, select: {id: true}}))?.id
            : undefined;
        const externalAuthor = user ? undefined : {name: m.name, avatarUrl: m.avatarUrl, discordUserId: m.discordUserId};

        const message = await prisma.message.create({
            data: {
                userId: user?.id ?? null,
                channelId: VOLUNTEERS_CHANNEL_ID,
                content: Buffer.from(content, 'utf8'),
                discordID: m.discordMessageId,
                replyID,
                createdAt: new Date(),
                ...(externalAuthor ? {externalAuthor} : {}),
            },
        });

        const attachments = await linkAttachments(attachmentIds, message.id);
        const author = user
            ? {id: user.id, name: user.displayUsername || user.name, image: user.image, role: user.role}
            : {id: `discord:${m.discordUserId}`, name: m.name, image: m.avatarUrl, role: 'discord'};
        await broadcast(VOLUNTEERS_CHANNEL_ID, 'message', {
            id: message.id,
            author,
            content,
            timestamp: message.createdAt.getTime(),
            channel: {id: VOLUNTEERS_CHANNEL_ID},
            discordID: m.discordMessageId,
            reactions: [],
            replyID: replyID ?? null,
            edited: false,
            attachments,
        });
        if (user) {
            await recordMentions({id: message.id, channelId: VOLUNTEERS_CHANNEL_ID, authorId: user.id, authorName: author.name, content})
                .catch(e => console.warn('[mentions] not recorded:', e));
        }
        return reply.send({success: true, id: message.id});
    });

    // A message of the bridged channel edited or deleted on Discord (#76): Solar follows. Edits
    // only reach messages written on Discord; a deletion there (by its author or a moderator)
    // also removes a Solar member's message relayed through the webhook.
    app.post('/v1/bot/volunteers/messages/:discordMessageId/:change', {bodyLimit: 16 * 1024}, async (req, reply) => {
        if (!await bot(req, reply)) return;
        const {discordMessageId, change} = req.params as {discordMessageId: string; change: string};
        if (!/^\d{15,22}$/.test(discordMessageId) || !['edit', 'delete'].includes(change)) return reply.status(404).send({error: 'not_found'});
        const parsed = change === 'edit' ? z.object({content: z.string().trim().min(1).max(2000)}).safeParse(req.body ?? {}) : null;
        if (parsed && !parsed.success) return reply.status(400).send({error: 'invalid'});
        if (!bridgeActive(await readBridge())) return reply.status(409).send({error: 'bridge_off'});
        const message = await prisma.message.findFirst({where: {channelId: VOLUNTEERS_CHANNEL_ID, discordID: discordMessageId}, select: {id: true}});
        if (!message) return reply.status(404).send({error: 'unknown_message'});
        if (parsed) {
            const content = neutralizeHtml(parsed.data!.content);
            await prisma.message.update({where: {id: message.id}, data: {content: Buffer.from(content, 'utf8'), edited: true}});
            await broadcast(VOLUNTEERS_CHANNEL_ID, 'messageEdit', {messageID: message.id, content, edited: true});
        } else {
            await prisma.$transaction([prisma.reaction.deleteMany({where: {messageID: message.id}}), prisma.message.delete({where: {id: message.id}})]);
            await broadcast(VOLUNTEERS_CHANNEL_ID, 'messageDelete', {messageID: message.id});
        }
        return reply.send({success: true});
    });
}
