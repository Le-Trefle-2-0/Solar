import {hasPermission} from './roleAssignment.js';

/**
 * Watch mode (#335): a volunteer in training (tickets.spectate) asks from the permanence's
 * channel; the active manager approves once, and the trainee then reads, never writes, every
 * open écoute of the permanence, until they stop or the permanence ends; or refuses. The
 * permanence's chat says so, not the écoutes, so as not to disturb the volunteers listening.
 * (Older approvals were made for one écoute: they last until it ends.)
 */

export type SpectateStatus = 'pending' | 'approved' | 'refused' | 'ended';

export type SpectateRow = {
    id: string;
    eventId: string;
    userId: string;
    status: string;
    ticket: {id: number; channelId: string | null; statusName: string} | null;
};

/**
 * Still going on: waiting for a manager, or approved, during the permanence it was made in
 * (`currentEventId`, the permanence on now). An older approval for one écoute lasts while it is open.
 */
export function isOpenRequest(r: Pick<SpectateRow, 'status' | 'ticket' | 'eventId'>, currentEventId: string | null): boolean {
    if (r.status !== 'pending' && r.status !== 'approved') return false;
    if (r.status === 'approved' && r.ticket) return r.ticket.statusName === 'started' || r.ticket.statusName === 'waiting';
    return r.eventId === currentEventId;
}

export type RequestRefusal = 'forbidden' | 'no_permanence' | 'wrong_channel' | 'already_requested';

/** Asking is for trainees, from the channel of the permanence on now, one request at a time. */
export function requestRefusal(input: {
    permissions: string[];
    permanenceChannelId: string | null;
    channelId: unknown;
    hasOpenRequest: boolean;
}): RequestRefusal | null {
    if (!hasPermission(input.permissions, 'tickets.spectate')) return 'forbidden';
    if (!input.permanenceChannelId) return 'no_permanence';
    if (input.channelId !== input.permanenceChannelId) return 'wrong_channel';
    if (input.hasOpenRequest) return 'already_requested';
    return null;
}

export const ticketReference = (id: number) => String(id).padStart(5, '0');
