import {prisma} from '../prisma.js';
import {broadcast} from './broadcast.js';
import {findDirectParticipants, isDirectChannel} from './directMessages.js';

/**
 * Mentions in messages: "<@userId>" in the stored text (same format as apps/web/lib/mentions.ts).
 * Each mentioned member gets a mention counted on the channel until they read it, and hears of it
 * at once (sidebar count, desktop notification).
 */
export const MENTION_RE = /<@([A-Za-z0-9_-]{1,128})>/g;
export const MAX_MENTIONS = 20;

export function mentionedIds(content: string): string[] {
    return [...new Set([...content.matchAll(MENTION_RE)].map(m => m[1]))];
}

const DELETED_EMAIL_DOMAIN = '@compte-supprime.invalid';

/** Characters of a message shown in an in-app notice */
export const PREVIEW_MAX = 160;

/**
 * A message as a notice shows it: mentions as "@Name" (an unknown member as "@membre"), on one
 * line, cut at PREVIEW_MAX characters.
 */
export function messagePreview(content: string, names: Map<string, string>): string {
    const text = content
        .replace(MENTION_RE, (_m, id: string) => `@${names.get(id) ?? 'membre'}`)
        .replace(/\s+/g, ' ')
        .trim();
    return text.length > PREVIEW_MAX ? `${text.slice(0, PREVIEW_MAX - 1).trimEnd()}…` : text;
}

/** The display names of the members a message mentions */
export async function mentionNames(content: string): Promise<Map<string, string>> {
    const ids = mentionedIds(content).slice(0, MAX_MENTIONS);
    if (!ids.length) return new Map();
    const users = await prisma.user.findMany({where: {id: {in: ids}}, select: {id: true, name: true, displayUsername: true}});
    return new Map(users.map(u => [u.id, (u.displayUsername || u.name || 'membre') as string]));
}

/**
 * Who a message may mention: in a direct conversation its other member; in the shared and
 * permanence channels any member. Écoutes are left out: their messages reach the visitor.
 */
export async function recordMentions(message: {id: number; channelId: string; authorId: string; authorName: string; authorImage?: string | null; content: string}) {
    const ids = mentionedIds(message.content).filter(id => id !== message.authorId).slice(0, MAX_MENTIONS);
    if (!ids.length) return;
    if (await prisma.ticket.findUnique({where: {channelId: message.channelId}, select: {id: true}})) return;
    let allowed: string[];
    if (isDirectChannel(message.channelId)) {
        const participants = await findDirectParticipants(message.channelId);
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
    // The in-app notice shows who, where and the message's start (the member may read that channel)
    const preview = messagePreview(message.content, await mentionNames(message.content));
    const from = {id: message.authorId, name: message.authorName, image: message.authorImage ?? null};
    for (const userId of allowed) {
        await broadcast(null, 'mention', {channelId: message.channelId, messageId: message.id, from, preview}, {userId});
    }
}
