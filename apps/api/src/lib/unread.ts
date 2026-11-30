import {prisma} from '../prisma.js';

/**
 * My écoutes in progress with a message I have not read: the latest message is someone else's and
 * came after I last read the channel (the website's rule for its sidebar). The mobile app shows
 * them with a dot and counts them on its icon.
 */

export type ChannelLatest = {channelId: string; latest: {at: Date; userId: string | null} | null; lastRead: Date | null};

export function isUnread(c: ChannelLatest, userId: string): boolean {
    if (!c.latest) return false;
    if (c.latest.userId === userId) return false;
    return !c.lastRead || c.latest.at > c.lastRead;
}

export async function unreadEcoutes(userId: string): Promise<string[]> {
    const tickets = await prisma.ticket.findMany({
        where: {assignedUserId: userId, statusName: 'started', channelId: {not: null}},
        select: {channelId: true},
    });
    const channelIds = tickets.map(t => t.channelId!);
    if (!channelIds.length) return [];
    const [reads, channels] = await Promise.all([
        prisma.userChannelRead.findMany({where: {userId, channelId: {in: channelIds}}, select: {channelId: true, lastRead: true}}),
        prisma.channel.findMany({
            where: {id: {in: channelIds}},
            select: {id: true, messages: {orderBy: {createdAt: 'desc'}, take: 1, select: {createdAt: true, userId: true}}},
        }),
    ]);
    const lastRead = new Map(reads.map(r => [r.channelId, r.lastRead]));
    return channels
        .map(c => ({
            channelId: c.id,
            latest: c.messages[0] ? {at: c.messages[0].createdAt, userId: c.messages[0].userId} : null,
            lastRead: lastRead.get(c.id) ?? null,
        }))
        .filter(c => isUnread(c, userId))
        .map(c => c.channelId);
}
