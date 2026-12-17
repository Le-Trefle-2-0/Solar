import {z} from "zod";

/** The shared volunteers' channel, open to every signed-in user. */
export const PUBLIC_CHANNEL_ID = "1";
/** The volunteers' chat (bridged with Discord when set up): open like the shared channel. */
export const VOLUNTEERS_CHANNEL_ID = "benevoles";

export const MESSAGE_MAX_LENGTH = 2000;

/**
 * What a client may send to the saveMessage server action. The author is never
 * part of it: it always comes from the session (#238).
 */
export const MessageInputSchema = z.object({
    channelId: z.string().min(1).max(64),
    content: z.string().min(1).max(MESSAGE_MAX_LENGTH),
    replyID: z.number().int().positive().nullable().optional(),
}).strict();

export type MessageInput = z.infer<typeof MessageInputSchema>;

function has(permissions: string[], permission: string) {
    return permissions.includes("admin.sudo") || permissions.includes(permission);
}

/** The bot account (ids "bot_…"): carries the Discord écoutes, never a person. */
const isBot = (userId: string, permissions: string[]) => userId.startsWith("bot_") && has(permissions, "tickets.read_all");

export interface ChannelAccess {
    channelId: string;
    userId: string;
    permissions: string[];
    /** Volunteer assigned to the ticket behind this channel; null if none or no ticket. */
    assignedUserId: string | null;
    /** The channel of a permanence (planning event): open to every signed-in member. */
    isPermanence?: boolean;
    /** A direct conversation ("dm-…"): its two members, and no one else whatever their permissions. */
    participantIds?: string[];
    /** An écoute: the active managers of the permanence (#334) and the owner, see ticketPeople.ts. */
    managerIds?: string[];
    /** An écoute: the trainees observing it, read-only, while it is open (#335). */
    spectatorIds?: string[];
}

/**
 * An écoute is for (#333): its volunteer, the active managers of the permanence, and, read-only,
 * the trainees observing it. No permission opens it to anyone else, not even admin.sudo; only the
 * bot account keeps tickets.read_all. Same rules as apps/api/src/lib/channelAccess.ts.
 */
export function canReadTicket({userId, permissions, assignedUserId, managerIds, spectatorIds}: Omit<ChannelAccess, "channelId">): boolean {
    if (isBot(userId, permissions)) return true;
    if (managerIds?.includes(userId) && has(permissions, "tickets.attribute")) return true;
    if (spectatorIds?.includes(userId) && has(permissions, "tickets.spectate")) return true;
    // Being assigned is not enough on its own: the role must still allow listening (#249)
    return assignedUserId !== null && assignedUserId === userId && has(permissions, "tickets.send_message");
}

/** Read rule shared with GET /v1/messages/:channelId. */
export function canReadChannel(input: ChannelAccess): boolean {
    const {channelId, userId, isPermanence, participantIds} = input;
    if (participantIds) return participantIds.includes(userId);
    if (channelId === PUBLIC_CHANNEL_ID || channelId === VOLUNTEERS_CHANNEL_ID || isPermanence) return true;
    return canReadTicket(input);
}

/**
 * Write rule: open channels; in an écoute, its volunteer (tickets.send_message), or an active
 * manager whose role writes in every écoute (tickets.send_message_all). Trainees never write.
 */
export function canWriteChannel({channelId, userId, permissions, assignedUserId, isPermanence, participantIds, managerIds}: ChannelAccess): boolean {
    if (participantIds) return participantIds.includes(userId);
    if (channelId === PUBLIC_CHANNEL_ID || channelId === VOLUNTEERS_CHANNEL_ID || isPermanence) return true;
    if (has(permissions, "tickets.send_message_all")
        && (isBot(userId, permissions) || (!!managerIds?.includes(userId) && has(permissions, "tickets.attribute")))) return true;
    return assignedUserId !== null && assignedUserId === userId && has(permissions, "tickets.send_message");
}
