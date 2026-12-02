import {prisma} from '../prisma.js';

/**
 * Direct messages between two members. Their channel's id starts with DIRECT_PREFIX, so the access
 * rules, the WebSocket service and the unread marks can tell them apart without a lookup; only the
 * two members of the conversation may read or write it (see channelAccess.ts). Same prefix as
 * apps/web/lib/direct-messages.ts and apps/ws/src/server.ts.
 */
export const DIRECT_PREFIX = 'dm-';

export const isDirectChannel = (channelId: string) => channelId.startsWith(DIRECT_PREFIX);

/** The two members of a direct conversation, or [] if there is none behind this channel. */
export async function findDirectParticipants(channelId: string): Promise<string[]> {
    const conversation = await prisma.directConversation.findUnique({
        where: {channelId},
        select: {userAId: true, userBId: true},
    });
    return conversation ? [conversation.userAId, conversation.userBId] : [];
}

/** The other member of the conversation, for `userId`. */
export const otherParticipant = (participants: string[], userId: string) =>
    participants.find(id => id !== userId) ?? null;
