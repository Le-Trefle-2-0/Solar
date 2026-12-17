import prisma from "@/lib/prisma";
import {can, getOwnerId} from "@/lib/userPermissions";
import {canReadTicket} from "@/lib/security/channelAccess";

/**
 * Who an écoute is for, besides its volunteer (#333): the active managers of the permanence
 * (#334), joined by the owner, who may open every live écoute, and the trainees in watch mode (#335). Same rules as apps/api/src/lib/activeManagers.ts:
 * the permanence running now (or starting within 30 minutes), else the last one that ended,
 * whose active managers keep the écoutes still open until the next permanence's take over.
 */

const JOIN_EARLY_MS = 30 * 60_000;
const select = {id: true, start: true, end: true} as const;

/** The running permanence ending last, else the one about to start (pickCurrentPermanence). */
async function currentPermanence(now: Date) {
    const events = await prisma.event.findMany({
        where: {end: {gt: now}, start: {lte: new Date(now.getTime() + JOIN_EARLY_MS)}},
        select,
    });
    const t = now.getTime();
    const running = events.filter(e => e.start.getTime() <= t).sort((a, b) => b.end.getTime() - a.end.getTime())[0];
    return running ?? events.sort((a, b) => a.start.getTime() - b.start.getTime())[0] ?? null;
}

/** managerIds: the active managers, and the owner (ecouteOverseerIds in the API). */
export type TicketPeople = {managerIds: string[]; watcherIds: string[]};

export async function ticketPeople(now = new Date()): Promise<TicketPeople> {
    const current = await currentPermanence(now);
    const reference = current ?? await prisma.event.findFirst({where: {end: {lte: now}}, orderBy: {end: "desc"}, select});
    const [managers, watchers, ownerId] = await Promise.all([
        reference ? prisma.permanenceManager.findMany({where: {eventId: reference.id, until: null}, select: {userId: true}}) : [],
        current ? prisma.spectateRequest.findMany({where: {eventId: current.id, status: "approved", ticketId: null}, select: {userId: true}}) : [],
        getOwnerId(),
    ]);
    return {managerIds: [...new Set([...managers.map(m => m.userId), ...(ownerId ? [ownerId] : [])])], watcherIds: [...new Set(watchers.map(w => w.userId))]};
}

/** An active manager now (or the owner), with a role that still lets them assign écoutes. */
export const isActiveManager = (userId: string, permissions: string[], people: TicketPeople) =>
    can(permissions, "tickets.attribute") && people.managerIds.includes(userId);

/**
 * May read this écoute: its volunteer, an active manager, the owner, a trainee observing while it is open
 * (watch mode, or an older approval for this écoute), the bot account.
 */
export function mayReadTicket(
    access: {userId: string; permissions: string[]},
    ticket: {assignedUserId: string | null; statusName: string; approvedSpectator?: boolean},
    people: TicketPeople,
): boolean {
    const open = ticket.statusName === "waiting" || ticket.statusName === "started";
    const watching = open && (people.watcherIds.includes(access.userId) || !!ticket.approvedSpectator);
    return canReadTicket({
        userId: access.userId,
        permissions: access.permissions,
        assignedUserId: ticket.assignedUserId,
        managerIds: people.managerIds,
        spectatorIds: watching ? [access.userId] : [],
    });
}
