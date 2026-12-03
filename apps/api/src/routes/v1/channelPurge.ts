import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {getUserPermissions, hasPermission} from '../../lib/permissions.js';
import {broadcast} from '../../lib/broadcast.js';
import {findTicketAccess, isPermanenceChannel, PUBLIC_CHANNEL_ID, VOLUNTEERS_CHANNEL_ID} from '../../lib/channelAccess.js';
import {isDirectChannel} from '../../lib/directMessages.js';

/**
 * Deleting every message of a chat channel at once (#330), for those holding
 * messages.purge_channel. Only the channels open to every member: the shared channel, the
 * volunteers' chat and the permanences' channels. Never an écoute (its history follows its own
 * retention rules) nor a direct conversation (private to its two members).
 */

export const PURGE_PERMISSION = 'messages.purge_channel';

export type PurgeableKind = 'public' | 'volunteers' | 'permanence';

/** What kind of open channel this is, or null when it may not be purged. */
export async function purgeableKind(
    channelId: string,
    isTicket: (channelId: string) => Promise<boolean>,
    isPermanence: (channelId: string) => Promise<boolean>,
): Promise<PurgeableKind | null> {
    if (channelId === PUBLIC_CHANNEL_ID) return 'public';
    if (channelId === VOLUNTEERS_CHANNEL_ID) return 'volunteers';
    if (isDirectChannel(channelId) || await isTicket(channelId)) return null;
    return await isPermanence(channelId) ? 'permanence' : null;
}

export interface ChannelPurgeDeps {
    authenticate: (req: any) => Promise<string | null | undefined>;
    getPermissions: (userId: string) => Promise<string[]>;
    isTicket: (channelId: string) => Promise<boolean>;
    isPermanence: (channelId: string) => Promise<boolean>;
    /** How many messages the channel holds, and the newest one's id (null when empty). */
    countMessages: (channelId: string) => Promise<{count: number; lastId: number | null}>;
    /** Deletes the channel's messages up to `upTo` (included), with their reactions; how many. */
    deleteMessages: (channelId: string, upTo: number) => Promise<number>;
    /** No name in it: the volunteers' chat is bridged with Discord. */
    notify: (channelId: string, data: {channelId: string; deleted: number; upTo: number}) => Promise<void>;
}

/** Messages of a channel outside any écoute: a second guard, whatever the channel is. */
const outsideEcoutes = (channelId: string) => ({channelId, ticketId: null});

const defaultDeps: ChannelPurgeDeps = {
    authenticate,
    getPermissions: getUserPermissions,
    isTicket: async channelId => !!(await findTicketAccess(channelId)),
    isPermanence: isPermanenceChannel,
    countMessages: async channelId => {
        const [count, last] = await Promise.all([
            prisma.message.count({where: outsideEcoutes(channelId)}),
            prisma.message.findFirst({where: outsideEcoutes(channelId), orderBy: {id: 'desc'}, select: {id: true}}),
        ]);
        return {count, lastId: last?.id ?? null};
    },
    deleteMessages: async (channelId, upTo) => prisma.$transaction(async tx => {
        const where = {...outsideEcoutes(channelId), id: {lte: upTo}};
        // Reactions do not cascade; mentions do
        await tx.reaction.deleteMany({where: {message: where}});
        return (await tx.message.deleteMany({where})).count;
    }),
    notify: (channelId, data) => broadcast(channelId, 'channelPurged', data),
};

export async function registerChannelPurgeRoutes(app: FastifyInstance, deps: ChannelPurgeDeps = defaultDeps) {
    /** The person signed in when they may purge this channel; replies otherwise. */
    async function allowed(req: any, reply: any): Promise<{userId: string; channelId: string; kind: PurgeableKind} | null> {
        const userId = await deps.authenticate(req);
        if (!userId) {
            reply.status(401).send('unauthorized');
            return null;
        }
        if (!hasPermission(await deps.getPermissions(userId), PURGE_PERMISSION)) {
            reply.status(403).send({success: false, message: `Accès refusé : permission ${PURGE_PERMISSION} requise`});
            return null;
        }
        const {id: channelId} = req.params as {id: string};
        if (typeof channelId !== 'string' || !channelId || channelId.length > 64) {
            reply.status(400).send({success: false, message: 'Salon invalide.'});
            return null;
        }
        const kind = await purgeableKind(channelId, deps.isTicket, deps.isPermanence);
        if (!kind) {
            reply.status(403).send({success: false, message: "Seuls les salons ouverts à tous les membres peuvent être vidés (jamais une écoute ni un message privé)."});
            return null;
        }
        return {userId, channelId, kind};
    }

    // GET /v1/channel/:id/purge: how many messages emptying the channel would delete
    app.get('/v1/channel/:id/purge', async (req, reply) => {
        const ok = await allowed(req, reply);
        if (!ok) return;
        const {count, lastId} = await deps.countMessages(ok.channelId);
        return reply.send({success: true, kind: ok.kind, count, upTo: lastId});
    });

    // POST /v1/channel/:id/purge {upTo}: deletes the messages the preview counted (those up to
    // `upTo`; any written since stay), then tells everyone who has the channel open
    app.post('/v1/channel/:id/purge', async (req, reply) => {
        const ok = await allowed(req, reply);
        if (!ok) return;
        const parsed = z.object({upTo: z.number().int().positive()}).safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({success: false, message: 'upTo requis : le dernier message de l\'aperçu.'});
        const deleted = await deps.deleteMessages(ok.channelId, parsed.data.upTo);
        req.log.info({channelId: ok.channelId, deleted, by: ok.userId}, 'channel purged');
        await deps.notify(ok.channelId, {channelId: ok.channelId, deleted, upTo: parsed.data.upTo});
        return reply.send({success: true, deleted});
    });
}
