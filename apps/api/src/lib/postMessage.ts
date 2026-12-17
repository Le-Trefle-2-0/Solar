import {prisma} from '../prisma.js';
import {broadcast} from './broadcast.js';
import {neutralizeHtml} from './sanitize.js';
import {isTicketWritable} from './ticketWrites.js';
import {pushDirectMessage, pushTicketMessage} from './push.js';
import {findDirectParticipants, isDirectChannel, otherParticipant} from './directMessages.js';
import {mentionNames, messagePreview, recordMentions} from './mentions.js';
import {relayToDiscord} from './volunteersBridge.js';
import {type AttachmentView, linkAttachments} from './attachments.js';

export interface PostedMessage {
    id: number;
    author: {id: string; image: string | null; name: string; role: string | null};
    content: string;
    timestamp: number;
    channel: {id: string};
    discordID: string | null;
    reactions: never[];
    replyID: number | null;
    edited: boolean;
    /** Images sent with it (lib/attachments.ts) */
    attachments: AttachmentView[];
}

/**
 * Stores a message of `userId` (whose right to write in the channel was checked) and tells
 * everyone concerned: the channel's room, the écoute's volunteer, Discord when bridged, those it
 * mentions, the other member of a direct conversation. POST /v1/messages, and scheduled messages
 * when their time comes.
 */
export async function postMessage(input: {userId: string; channelId: string; content: string; replyID?: number | null; attachmentIds?: string[]}):
    Promise<{message: PostedMessage} | {error: 'user_not_found' | 'ticket_closed'}> {
    const {userId, channelId} = input;
    const content = neutralizeHtml(input.content);
    const user = await prisma.user.findUnique({where: {id: userId}});
    if (!user) return {error: 'user_not_found'};

    const ticket = await prisma.ticket.findFirst({where: {channelId}});
    if (!isTicketWritable(ticket)) return {error: 'ticket_closed'};

    // A reply quotes a message of the same channel only
    const replyID = input.replyID
        ? (await prisma.message.findFirst({where: {id: input.replyID, channelId}, select: {id: true}}))?.id
        : undefined;

    const message = await prisma.message.create({
        data: {
            userId,
            channelId,
            ticketId: ticket?.id,
            content: Buffer.from(content, 'utf8'),
            replyID,
            createdAt: new Date(),
        },
    });
    // Its images, checked as the author's own and not sent yet by the route (claimAttachments)
    const attachments = await linkAttachments(input.attachmentIds ?? [], message.id);

    const messageData: PostedMessage = {
        id: message.id,
        author: {
            id: user.id,
            image: user.image,
            name: (user.displayUsername || user.name) as string,
            role: user.role,
        },
        content,
        timestamp: message.createdAt.getTime(),
        channel: {id: channelId},
        discordID: message.discordID,
        reactions: [],
        replyID: message.replyID ?? null,
        edited: message.edited,
        attachments,
    };

    await broadcast(channelId, 'message', messageData);
    // Its volunteer's phone, if another person (a manager) wrote
    pushTicketMessage(channelId, userId);
    // The volunteers' chat bridged with Discord: copied there (in the background)
    void relayToDiscord({id: message.id, channelId, userId, content, attachments})
        .catch(e => console.warn('[bridge] not sent to Discord:', (e as Error).message));
    // Those it mentions see it counted on the channel
    await recordMentions({id: message.id, channelId, authorId: userId, authorName: messageData.author.name, authorImage: messageData.author.image, content})
        .catch(e => console.warn('[mentions] not recorded:', e));
    // A direct message: the other member hears of it wherever they are in Solar (sidebar,
    // desktop notification), and on their phone
    if (isDirectChannel(channelId)) {
        const recipientId = otherParticipant(await findDirectParticipants(channelId), userId);
        if (recipientId) {
            const preview = messagePreview(content, await mentionNames(content));
            await broadcast(null, 'directMessage', {channelId, messageId: message.id, from: messageData.author, preview}, {userId: recipientId});
            pushDirectMessage(recipientId, messageData.author.name, channelId);
        }
    }
    return {message: messageData};
}
