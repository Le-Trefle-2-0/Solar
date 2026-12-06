import type {FastifyInstance} from 'fastify';
import {authenticate} from '../../auth.js';
import {prisma} from '../../prisma.js';
import {PUBLIC_CHANNEL_ID, VOLUNTEERS_CHANNEL_ID} from '../../lib/channelAccess.js';
import {mentionNames, messagePreview} from '../../lib/mentions.js';
import {isSystemMarker} from '../../lib/systemMessage.js';
import {isUnread} from '../../lib/unread.js';
import {bridgeActive, readBridge} from '../../lib/volunteersBridge.js';
import {presenceDefaultDeps} from './presence.js';

/**
 * The conversations every member shares, as the mobile app's Discussions tab lists them: Discussion
 * BE libre, Chat bénévoles (bridged with Discord when set up), and the channel of the permanence the
 * Permanence tab shows. Each with its latest message, whether it is unread (the website's sidebar
 * rule) and how many mentions of me wait in it.
 */

export const SHARED_CHANNELS = [
    {id: PUBLIC_CHANNEL_ID, name: 'Discussion BE libre'},
    {id: VOLUNTEERS_CHANNEL_ID, name: 'Chat bénévoles'},
] as const;

/** Mentions older than this were read long ago, or never will be (the website's bound too). */
const MENTIONS_SINCE_MS = 90 * 86_400_000;

export interface LatestMessage {
    at: Date;
    userId: string | null;
    content: string;
    /** The Solar member who wrote it (pseudo, else name), if any */
    authorName: string | null;
    /** Written on Discord by someone without a Solar account, or a line from Solar itself */
    externalAuthor: unknown;
}

export interface SharedChannelsDeps {
    authenticate: (req: any) => Promise<string | null | undefined>;
    latest: (channelIds: string[]) => Promise<Map<string, LatestMessage>>;
    lastRead: (userId: string, channelIds: string[]) => Promise<Map<string, Date>>;
    /** Mentions of the member in these channels since `since`, with when they were made */
    mentions: (userId: string, channelIds: string[], since: Date) => Promise<{channelId: string; createdAt: Date}[]>;
    names: (content: string) => Promise<Map<string, string>>;
    bridged: () => Promise<boolean>;
    chatPermanence: (now: Date) => Promise<{id: string; channelID: string} | null>;
}

const contentText = (content: unknown): string =>
    Buffer.isBuffer(content) ? content.toString('utf8')
        : content instanceof Uint8Array ? Buffer.from(content).toString('utf8')
            : typeof content === 'string' ? content : '';

export const sharedChannelsDefaultDeps: SharedChannelsDeps = {
    authenticate,
    latest: async (channelIds) => {
        const rows = await prisma.channel.findMany({
            where: {id: {in: channelIds}},
            select: {
                id: true,
                messages: {
                    where: {internal: false},
                    orderBy: {createdAt: 'desc'},
                    take: 1,
                    select: {createdAt: true, userId: true, content: true, externalAuthor: true, user: {select: {name: true, displayUsername: true}}},
                },
            },
        });
        return new Map(rows.flatMap(c => {
            const m = c.messages[0];
            return m ? [[c.id, {
                at: m.createdAt,
                userId: m.userId,
                content: contentText(m.content),
                authorName: m.user ? (m.user.displayUsername || m.user.name) : null,
                externalAuthor: m.externalAuthor,
            }] as [string, LatestMessage]] : [];
        }));
    },
    lastRead: async (userId, channelIds) => new Map((await prisma.userChannelRead.findMany({
        where: {userId, channelId: {in: channelIds}},
        select: {channelId: true, lastRead: true},
    })).map(r => [r.channelId, r.lastRead])),
    mentions: (userId, channelIds, since) => prisma.messageMention.findMany({
        where: {userId, channelId: {in: channelIds}, createdAt: {gt: since}},
        select: {channelId: true, createdAt: true},
    }),
    names: mentionNames,
    bridged: async () => bridgeActive(await readBridge()),
    chatPermanence: presenceDefaultDeps.chatPermanence!,
};

/** Who wrote a message, as the list shows it: "Vous", the member, the Discord name, or nobody (Solar's own lines). */
export function latestAuthor(latest: LatestMessage, userId: string): string | null {
    if (latest.userId === userId) return 'Vous';
    if (latest.authorName) return latest.authorName;
    if (isSystemMarker(latest.externalAuthor)) return null;
    const external = latest.externalAuthor as {name?: unknown} | null;
    return typeof external?.name === 'string' && external.name ? external.name : 'Un membre';
}

/** Mentions not read yet: made after the member last read the channel. */
export function countMentions(rows: {channelId: string; createdAt: Date}[], lastRead: Map<string, Date>): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const r of rows) {
        const read = lastRead.get(r.channelId);
        if (read && r.createdAt <= read) continue;
        counts[r.channelId] = (counts[r.channelId] ?? 0) + 1;
    }
    return counts;
}

export async function registerSharedChannelsRoutes(app: FastifyInstance, deps: SharedChannelsDeps = sharedChannelsDefaultDeps) {
    // GET /v1/channels/shared: open to every signed-in member, like the channels themselves
    app.get('/v1/channels/shared', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');

        const now = new Date();
        const permanence = await deps.chatPermanence(now);
        const ids: string[] = [...SHARED_CHANNELS.map(c => c.id), ...(permanence ? [permanence.channelID] : [])];
        const [latest, lastRead, mentionRows, bridged] = await Promise.all([
            deps.latest(ids),
            deps.lastRead(userId, ids),
            deps.mentions(userId, ids, new Date(now.getTime() - MENTIONS_SINCE_MS)),
            deps.bridged(),
        ]);
        const mentions = countMentions(mentionRows, lastRead);
        const unread = (id: string) => isUnread({channelId: id, latest: latest.get(id) ?? null, lastRead: lastRead.get(id) ?? null}, userId);

        const channels = await Promise.all(SHARED_CHANNELS.map(async c => {
            const m = latest.get(c.id);
            return {
                id: c.id,
                name: c.name,
                bridged: c.id === VOLUNTEERS_CHANNEL_ID && bridged,
                unread: unread(c.id),
                mentions: mentions[c.id] ?? 0,
                latest: m ? {
                    author: latestAuthor(m, userId),
                    preview: messagePreview(m.content, await deps.names(m.content)),
                    at: m.at.toISOString(),
                } : null,
            };
        }));

        return reply.send({
            channels,
            permanence: permanence ? {
                channelId: permanence.channelID,
                unread: unread(permanence.channelID),
                mentions: mentions[permanence.channelID] ?? 0,
            } : null,
        });
    });
}
