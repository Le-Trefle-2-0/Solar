import {prisma} from '../prisma.js';
import {getUserPermissions} from './permissions.js';
import {hasPermission} from './roleAssignment.js';
import {findDirectParticipants, isDirectChannel} from './directMessages.js';
import {isBotAccount} from './accountStanding.js';
import {ecouteOverseerIds, watchingTraineeIds} from './activeManagers.js';

/**
 * Who may read or write a channel. Same rules as apps/web/lib/security/channelAccess.ts,
 * used by every channel route and by the WebSocket service (through /v1/internal/ws/*).
 *
 * Open channels (the shared volunteers' channel and every permanence's channel) are for every
 * signed-in member, whatever their permissions and whether or not they signed up for the
 * permanence. An écoute is for (#333): its volunteer, the active managers of the permanence
 * (activeManagers.ts, #334), the owner, and, read-only while it is open, the volunteers in training the
 * active manager allowed to observe (#335). No permission opens it to anyone else, not even
 * admin.sudo: only the owner, and the bot account, which carries the Discord écoutes, keeps tickets.read_all.
 * (The visitor reaches their own écoute through the widget session, not these rules.)
 * Direct messages are for their two members only: no permission opens them to anyone else.
 */

/** The shared volunteers' channel. */
export const PUBLIC_CHANNEL_ID = '1';
/** The volunteers' chat (bridged with Discord when set up): open like the shared channel. */
export const VOLUNTEERS_CHANNEL_ID = 'benevoles';

export interface ChannelAccessInput {
    channelId: string;
    userId: string;
    permissions: string[];
    /** Volunteer assigned to the ticket behind this channel; null if none or no ticket. */
    assignedUserId: string | null;
    /** The channel of a permanence (planning event). */
    isPermanence?: boolean;
    /** Volunteers in training allowed to observe this écoute while it is open. */
    spectatorIds?: string[];
    /** Active managers of the permanence, and the owner (ecouteOverseerIds): an écoute only. */
    managerIds?: string[];
    /** A direct conversation (channel id "dm-…"): its two members, or [] if there is none. */
    participantIds?: string[];
}

const isOpen = ({channelId, isPermanence}: ChannelAccessInput) =>
    channelId === PUBLIC_CHANNEL_ID || channelId === VOLUNTEERS_CHANNEL_ID || !!isPermanence;

/** The bot account: carries the Discord écoutes (relays both ways), never a person. */
const isBot = (userId: string, permissions: string[]) => isBotAccount(userId) && hasPermission(permissions, 'tickets.read_all');

/** An active manager of the permanence, with a role that still lets them assign écoutes. */
const isManager = (userId: string, permissions: string[], managerIds?: string[]) =>
    !!managerIds?.includes(userId) && hasPermission(permissions, 'tickets.attribute');

/** The volunteer of the écoute, with a role that still allows listening (#249). */
const isAssigned = (userId: string, permissions: string[], assignedUserId: string | null | undefined) =>
    !!assignedUserId && assignedUserId === userId && hasPermission(permissions, 'tickets.send_message');

export function canReadChannel(input: ChannelAccessInput): boolean {
    if (input.participantIds) return input.participantIds.includes(input.userId);
    if (isOpen(input)) return true;
    if (isBot(input.userId, input.permissions)) return true;
    if (isManager(input.userId, input.permissions, input.managerIds)) return true;
    // Observing, read-only: approved by the active manager, and still allowed by the role
    if (input.spectatorIds?.includes(input.userId) && hasPermission(input.permissions, 'tickets.spectate')) return true;
    return isAssigned(input.userId, input.permissions, input.assignedUserId);
}

/**
 * Acting on a ticket itself (details, notes, categories, closing, transmission): its volunteer, or
 * an active manager of the permanence (#333). Not the trainees, who only read the conversation.
 */
export function canAccessTicket(permissions: string[], assignedUserId: string | null | undefined, userId: string, managerIds: readonly string[]): boolean {
    if (isBot(userId, permissions)) return true;
    if (isManager(userId, permissions, [...managerIds])) return true;
    return isAssigned(userId, permissions, assignedUserId);
}

export function canWriteChannel(input: ChannelAccessInput): boolean {
    if (input.participantIds) return input.participantIds.includes(input.userId);
    if (isOpen(input)) return true;
    if (isBot(input.userId, input.permissions) && hasPermission(input.permissions, 'tickets.send_message_all')) return true;
    // An active manager steps into any écoute, if the role allows writing in all of them
    if (isManager(input.userId, input.permissions, input.managerIds) && hasPermission(input.permissions, 'tickets.send_message_all')) return true;
    return isAssigned(input.userId, input.permissions, input.assignedUserId);
}

/** A permanence's text channel (Event.channelID). */
export async function isPermanenceChannel(channelId: string): Promise<boolean> {
    if (channelId === PUBLIC_CHANNEL_ID) return false;
    return !!(await prisma.event.findFirst({where: {channelID: channelId}, select: {id: true}}));
}

export type TicketAccessRow = {assignedUserId: string | null; spectatorIds?: string[]; managerIds?: string[]};

/** An écoute is open while it waits for a volunteer or is in progress: what trainees observe. */
export const OBSERVABLE_TICKET_STATUSES = ['waiting', 'started'];

/**
 * Who an écoute is for: its volunteer, the active managers, and the trainees observing while it is
 * open (in watch mode for the permanence, or, older approvals, for this écoute).
 */
export async function findTicketAccess(channelId: string): Promise<TicketAccessRow | null> {
    const ticket = await prisma.ticket.findUnique({
        where: {channelId},
        select: {
            assignedUserId: true,
            statusName: true,
            spectators: {where: {status: 'approved'}, select: {userId: true}},
        },
    });
    if (!ticket) return null;
    const open = OBSERVABLE_TICKET_STATUSES.includes(ticket.statusName);
    const [managerIds, watching] = await Promise.all([ecouteOverseerIds(), open ? watchingTraineeIds() : Promise.resolve([])]);
    return {
        assignedUserId: ticket.assignedUserId,
        // Observing ends with the écoute itself
        spectatorIds: open ? [...new Set([...ticket.spectators.map(s => s.userId), ...watching])] : [],
        managerIds,
    };
}

/**
 * What a channel is, for the access rules: its ticket's assignee and observers, a permanence
 * channel, or a direct conversation's two members.
 */
export async function describeChannel(
    channelId: string,
    findTicket: (channelId: string) => Promise<TicketAccessRow | null>,
    isPermanence: (channelId: string) => Promise<boolean>,
    findDirect: (channelId: string) => Promise<string[]> = findDirectParticipants,
): Promise<{assignedUserId: string | null; isPermanence: boolean; spectatorIds: string[]; managerIds?: string[]; participantIds?: string[]}> {
    if (channelId === PUBLIC_CHANNEL_ID) return {assignedUserId: null, isPermanence: false, spectatorIds: []};
    if (isDirectChannel(channelId)) {
        return {assignedUserId: null, isPermanence: false, spectatorIds: [], participantIds: await findDirect(channelId)};
    }
    const ticket = await findTicket(channelId);
    if (ticket) return {assignedUserId: ticket.assignedUserId, isPermanence: false, spectatorIds: ticket.spectatorIds ?? [], managerIds: ticket.managerIds ?? []};
    return {assignedUserId: null, isPermanence: await isPermanence(channelId), spectatorIds: []};
}

export async function getChannelAccess(userId: string, channelId: string, permissions?: string[]) {
    const [perms, channel] = await Promise.all([
        permissions ? Promise.resolve(permissions) : getUserPermissions(userId),
        describeChannel(channelId, findTicketAccess, isPermanenceChannel),
    ]);
    const input = {channelId, userId, permissions: perms, ...channel};
    return {read: canReadChannel(input), write: canWriteChannel(input)};
}
