"use server"
import prisma from "@/lib/prisma";
import {canWriteChannel, MessageInputSchema} from "@/lib/security/channelAccess";
import {neutralizeHtml} from "@/lib/security/sanitize";
import {getAccess} from "@/lib/userPermissions";
import {directParticipants, isDirectChannel} from "@/lib/direct-messages";
import {recordMentions} from "@/lib/mention-store";
import {ticketPeople} from "@/lib/security/ticketPeople";

/**
 * Server action: anyone can call it with any argument, so nothing from the
 * client is trusted (#238). The author is the session user, the channel rule is
 * checked and the content is validated before being touched.
 */
export const saveMessage = async (input: unknown) => {
    const parsed = MessageInputSchema.safeParse(input);
    if (!parsed.success) throw new Error("Invalid message");
    const {channelId, replyID} = parsed.data;

    // Null as well for banned accounts and those with missing documents (#247, #249)
    const access = await getAccess();
    if (!access) throw new Error("Unauthorized");
    const {userId, permissions} = access;

    const ticket = await prisma.ticket.findUnique({
        where: {channelId},
        select: {id: true, assignedUserId: true, statusName: true},
    });
    // A closed écoute's transcript is final, as in the API (apps/api/src/lib/ticketWrites.ts, #266)
    if (ticket && !["waiting", "started"].includes(ticket.statusName)) throw new Error("Ticket closed");
    // A permanence's channel is open to every member, signed up or not
    const isPermanence = !ticket && !!(await prisma.event.findFirst({where: {channelID: channelId}, select: {id: true}}));
    // A direct conversation: its two members only
    const participantIds = isDirectChannel(channelId) ? await directParticipants(channelId) : undefined;
    // An écoute: its volunteer, or an active manager of the permanence (#333, #334)
    const managerIds = ticket ? (await ticketPeople()).managerIds : undefined;
    if (!canWriteChannel({channelId, userId, permissions, assignedUserId: ticket?.assignedUserId ?? null, isPermanence, participantIds, managerIds})) {
        throw new Error("Forbidden");
    }

    // Defence in depth against stored XSS, as in the API (#163)
    const content = neutralizeHtml(parsed.data.content);
    const message = await prisma.message.create({
        data: {
            createdAt: new Date(),
            userId,
            channelId,
            ticketId: ticket?.id,
            content: Buffer.from(content, "utf8"),
            replyID: replyID ?? undefined,
        },
        select: {id: true},
    });
    // Those it mentions see it counted on the channel; a failure never loses the message
    await recordMentions({id: message.id, channelId, authorId: userId, content, isTicket: !!ticket})
        .catch(e => console.warn("[mentions] not recorded:", e));

    return {id: message.id, content};
}
