import type {FastifyInstance} from 'fastify';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {broadcast} from '../../lib/broadcast.js';
import {z} from "zod";

import {getUserPermissions, hasPermission} from '../../lib/permissions.js';
import {neutralizeHtml} from '../../lib/sanitize.js';
import {findTicketAccess, getChannelAccess, isPermanenceChannel} from '../../lib/channelAccess.js';
import {purgeableKind} from './channelPurge.js';
import {isTicketWritable} from '../../lib/ticketWrites.js';
import {postMessage} from '../../lib/postMessage.js';
import {channelTakesAttachments, claimAttachments, MAX_ATTACHMENTS_PER_MESSAGE} from '../../lib/attachments.js';
import {relayChangeToDiscord} from '../../lib/volunteersBridge.js';

async function checkAuth(req: any, reply: any) {
    const userId = await authenticate(req);
    if (!userId) {
        reply.status(401).send('unauthorized');
        return null;
    }
    return userId;
}

export const DELETE_PERMISSION = 'messages.delete';

export interface MessageChangeDeps {
    getAccess: (userId: string, channelId: string) => Promise<{read: boolean; write: boolean}>;
    getPermissions: (userId: string) => Promise<string[]>;
    /** The channel is open to every member (the chats a purge may empty) */
    isOpenChannel: (channelId: string) => Promise<boolean>;
}

const defaultChangeDeps: MessageChangeDeps = {
    getAccess: getChannelAccess,
    getPermissions: getUserPermissions,
    isOpenChannel: async channelId =>
        (await purgeableKind(channelId, async id => !!(await findTicketAccess(id)), isPermanenceChannel)) !== null,
};

/**
 * Who may edit or delete a message: its author while they may still write in its channel (not once
 * taken off an écoute), and a holder of messages.manage only in the channels open to every member
 * (never an écoute nor a direct conversation, which no permission opens), as the channel purge.
 * Deleting only: a holder of messages.delete removes any message of a channel they may read, the
 * écoutes and conversations they already see included (it never opens one to them).
 */
export async function mayChangeMessage(
    userId: string,
    message: {userId: string | null; channelId: string; ticketId: number | null},
    action: 'edit' | 'delete',
    deps: MessageChangeDeps = defaultChangeDeps,
): Promise<boolean> {
    const access = await deps.getAccess(userId, message.channelId);
    if (message.userId === userId && access.write) return true;
    if (!access.read) return false;
    const perms = await deps.getPermissions(userId);
    if (action === 'delete' && hasPermission(perms, DELETE_PERMISSION)) return true;
    if (message.userId === userId || message.ticketId) return false;
    return hasPermission(perms, 'messages.manage') && await deps.isOpenChannel(message.channelId);
}

/** The écoute a message belongs to is still open (#266). */
async function messageWritable(ticketId: number | null): Promise<boolean> {
    if (!ticketId) return true;
    return isTicketWritable(await prisma.ticket.findUnique({where: {id: ticketId}, select: {statusName: true}}));
}

export async function registerMessageRoutes(app: FastifyInstance) {
    app.post('/v1/messages', async (req, reply) => {
        const userId = await checkAuth(req, reply);
        if (!userId) return;

        const bodySchema = z.object({
            channelId: z.string().min(1).max(64),
            // Empty when it only carries images
            content: z.string().max(2000),
            attachmentIds: z.array(z.string().min(1).max(64)).max(MAX_ATTACHMENTS_PER_MESSAGE).optional(),
            // Accepted for older clients, never stored: only the bot links a message to Discord
            discordID: z.string().optional().nullable(),
            replyID: z.number().int().positive().optional().nullable(),
        });

        try {
            const body = bodySchema.parse(req.body);
            // Same rule as reading, for writing (#217)
            if (!(await getChannelAccess(userId, body.channelId)).write) {
                return reply.status(403).send({success: false, error: 'forbidden'});
            }
            const attachmentIds = [...new Set(body.attachmentIds ?? [])];
            if (!body.content.trim() && !attachmentIds.length) return reply.status(400).send({success: false, error: 'empty_message'});
            if (attachmentIds.length) {
                const isTicket = !!await prisma.ticket.findFirst({where: {channelId: body.channelId}, select: {id: true}});
                if (!channelTakesAttachments(body.channelId, await isPermanenceChannel(body.channelId), isTicket)) {
                    return reply.status(403).send({success: false, error: 'attachments_not_allowed'});
                }
                if (!await claimAttachments(attachmentIds, userId)) return reply.status(400).send({success: false, error: 'attachment_not_found'});
            }
            const posted = await postMessage({userId, channelId: body.channelId, content: body.content, replyID: body.replyID, attachmentIds});
            if ('error' in posted) {
                if (posted.error === 'user_not_found') return reply.status(404).send({success: false, error: 'User not found'});
                return reply.status(409).send({success: false, error: 'ticket_closed'});
            }
            const messageData = posted.message;
            return reply.send({success: true, message: messageData});
        } catch (e) {
            if (e instanceof z.ZodError) {
                return reply.status(400).send({success: false, error: e.flatten()});
            }
            req.log.error(e);
            return reply.status(500).send({success: false, error: 'internal_error'});
        }
    });

    app.delete('/v1/message/:id', async (req, reply) => {
        const userId = await checkAuth(req, reply);
        if (!userId) return;

        const {id} = req.params as { id: string };
        const messageIdNum = Number(id);
        if (Number.isNaN(messageIdNum)) {
            return reply.status(400).send({success: false, error: 'Invalid id'});
        }

        const message = await prisma.message.findUnique({where: {id: messageIdNum}});
        if (!message) return reply.status(404).send({success: false, error: 'Not found'});

        if (!(await mayChangeMessage(userId, message, 'delete'))) return reply.status(403).send({success: false, error: 'Forbidden'});
        if (!(await messageWritable(message.ticketId))) return reply.status(409).send({success: false, error: 'ticket_closed'});

        await prisma.reaction.deleteMany({where: {messageID: messageIdNum}});
        await prisma.message.delete({where: {id: messageIdNum}});

        // A volunteer's message already delivered on Discord: the bot deletes it there too (#76)
        await broadcast(message.channelId, 'messageDelete', {messageID: messageIdNum, ...discordRelay(message)});
        // The volunteers' chat bridged with Discord: its copy there too
        void relayChangeToDiscord(message, 'deleted').catch(e => req.log.warn(e, 'bridge deletion'));

        return reply.send({success: true, id: messageIdNum});
    });

    app.put('/v1/message/:id', async (req, reply) => {
        const userId = await checkAuth(req, reply);
        if (!userId) return;

        const {id} = req.params as { id: string };
        const messageIdNum = Number(id);
        if (Number.isNaN(messageIdNum)) {
            return reply.status(400).send({success: false, error: 'Invalid id'});
        }

        const body = (req.body ?? {}) as { content?: string };
        if (typeof body.content !== 'string' || body.content.trim().length === 0 || body.content.length > 2000) {
            return reply.status(400).send({success: false, error: 'Invalid content'});
        }
        const newContent = neutralizeHtml(body.content);

        const message = await prisma.message.findUnique({where: {id: messageIdNum}});
        if (!message) return reply.status(404).send({success: false, error: 'Not found'});

        if (!(await mayChangeMessage(userId, message, 'edit'))) return reply.status(403).send({success: false, error: 'Forbidden'});
        if (!(await messageWritable(message.ticketId))) return reply.status(409).send({success: false, error: 'ticket_closed'});

        const updated = await prisma.message.update({
            where: {id: messageIdNum},
            data: {
                content: Buffer.from(newContent, 'utf8'),
                edited: true,
            }
        });

        // Delivered on Discord: the bot edits it there too (#76)
        await broadcast(updated.channelId, 'messageEdit', {messageID: messageIdNum, content: newContent, edited: true, ...discordRelay(updated)});
        void relayChangeToDiscord(updated, {content: newContent}).catch(e => req.log.warn(e, 'bridge edit'));

        return reply.send({success: true, id: messageIdNum, content: newContent, edited: true});
    });
}

/**
 * For the bot (#76): the Discord message a volunteer's message of an écoute became once
 * delivered, so an edit or a deletion in Solar follows on Discord. The person's own messages
 * (no author in Solar) are never touched on Discord.
 */
export function discordRelay(message: {userId: string | null; discordID: string | null; ticketId: number | null; channelId: string; createdAt: Date}) {
    if (!message.userId || !message.discordID || !message.ticketId) return {};
    return {channelId: message.channelId, discordMessageId: message.discordID, timestamp: message.createdAt.getTime()};
}
