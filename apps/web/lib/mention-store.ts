import prisma from "@/lib/prisma";
import {broadcast} from "@/lib/broadcast";
import {MAX_MENTIONS, mentionedIds} from "@/lib/mentions";
import {directParticipants, isDirectChannel} from "@/lib/direct-messages";

const DELETED_EMAIL_DOMAIN = "@compte-supprime.invalid";

/**
 * Records who a new message mentions, and tells them at once (sidebar count, desktop
 * notification). In a direct conversation, only its other member; in the shared and permanence
 * channels, any member; never in an écoute, whose messages reach the visitor. Same rules as
 * apps/api/src/lib/mentions.ts.
 */
export async function recordMentions(message: {id: number; channelId: string; authorId: string; content: string; isTicket: boolean}) {
    if (message.isTicket) return;
    const ids = mentionedIds(message.content).filter(id => id !== message.authorId).slice(0, MAX_MENTIONS);
    if (!ids.length) return;
    let allowed: string[];
    if (isDirectChannel(message.channelId)) {
        const participants = await directParticipants(message.channelId);
        allowed = ids.filter(id => participants.includes(id));
    } else {
        // banned is NULL on most accounts: "not true" in SQL would leave them out too
        allowed = (await prisma.user.findMany({
            where: {id: {in: ids}, OR: [{banned: false}, {banned: null}], NOT: {email: {endsWith: DELETED_EMAIL_DOMAIN}}},
            select: {id: true},
        })).map(u => u.id);
    }
    if (!allowed.length) return;
    await prisma.messageMention.createMany({
        data: allowed.map(userId => ({messageId: message.id, channelId: message.channelId, userId})),
        skipDuplicates: true,
    });
    const author = await prisma.user.findUnique({where: {id: message.authorId}, select: {name: true, displayUsername: true}});
    const from = {id: message.authorId, name: author?.displayUsername || author?.name || "Un membre"};
    await Promise.all(allowed.map(userId => broadcast(null, "mention", {channelId: message.channelId, from}, {userId})));
}

/** Unread mentions per channel for a member: those after their last read of the channel. */
export async function mentionCounts(userId: string, lastRead: Map<string, Date>): Promise<Record<string, number>> {
    // Older ones were read long ago, or never will be: a bound keeps the query small
    const since = new Date(Date.now() - 90 * 86_400_000);
    const rows = await prisma.messageMention.findMany({
        where: {userId, createdAt: {gt: since}},
        select: {channelId: true, createdAt: true},
    });
    const counts: Record<string, number> = {};
    for (const r of rows) {
        const read = lastRead.get(r.channelId);
        if (read && r.createdAt <= read) continue;
        counts[r.channelId] = (counts[r.channelId] ?? 0) + 1;
    }
    return counts;
}
