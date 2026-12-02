import prisma from "@/lib/prisma";
import {DIRECT_PREFIX, isDirectChannel} from "@/lib/direct-channel";

export {isDirectChannel};

/** The two members of a direct conversation, or [] if there is none behind this channel. */
export async function directParticipants(channelId: string): Promise<string[]> {
    const conversation = await prisma.directConversation.findUnique({
        where: {channelId},
        select: {userAId: true, userBId: true},
    });
    return conversation ? [conversation.userAId, conversation.userBId] : [];
}

/** A pair is stored in one order only, so it has one conversation. */
const ordered = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);

/** The conversation between two members, created (with its channel) the first time. */
export async function directConversationBetween(userId: string, otherId: string): Promise<string> {
    const [userAId, userBId] = ordered(userId, otherId);
    const existing = await prisma.directConversation.findUnique({where: {userAId_userBId: {userAId, userBId}}, select: {channelId: true}});
    if (existing) return existing.channelId;
    const channelId = `${DIRECT_PREFIX}${crypto.randomUUID().replace(/-/g, "")}`;
    try {
        await prisma.$transaction([
            prisma.channel.create({data: {id: channelId, name: "Message privé"}}),
            prisma.directConversation.create({data: {channelId, userAId, userBId}}),
        ]);
        return channelId;
    } catch (e) {
        // Both opened it at the same time: the other one's conversation stands
        const raced = await prisma.directConversation.findUnique({where: {userAId_userBId: {userAId, userBId}}, select: {channelId: true}});
        if (raced) return raced.channelId;
        throw e;
    }
}

export type DirectConversationItem = {
    channelId: string;
    other: {id: string; name: string; image: string | null};
    lastMessageAt: number | null;
};

/** A member's conversations, the latest first; those without any message yet are left out. */
export async function directConversationsOf(userId: string): Promise<DirectConversationItem[]> {
    const rows = await prisma.directConversation.findMany({
        where: {OR: [{userAId: userId}, {userBId: userId}]},
        select: {
            channelId: true, userAId: true, userBId: true,
            channel: {select: {messages: {orderBy: {createdAt: "desc"}, take: 1, select: {createdAt: true}}}},
        },
    });
    const otherIds = rows.map(r => (r.userAId === userId ? r.userBId : r.userAId));
    const users = await prisma.user.findMany({
        where: {id: {in: otherIds}},
        select: {id: true, name: true, displayUsername: true, image: true},
    });
    const byId = new Map(users.map(u => [u.id, u]));
    return rows
        .map(r => {
            const otherId = r.userAId === userId ? r.userBId : r.userAId;
            const other = byId.get(otherId);
            return {
                channelId: r.channelId,
                other: {id: otherId, name: other?.displayUsername || other?.name || "Compte supprimé", image: other?.image ?? null},
                lastMessageAt: r.channel.messages[0]?.createdAt.getTime() ?? null,
            };
        })
        .filter(c => c.lastMessageAt !== null)
        .sort((a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0));
}
