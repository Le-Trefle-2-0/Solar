import {prisma} from '../prisma.js';
import {getActor} from './permissions.js';

/**
 * Who sees an ended écoute in the history (its transmission, its categories). Holding
 * management.ticket_history, or admin.sudo, opens the history page, not every écoute in it:
 * only those the member took part in, as its volunteer or as an active manager of the
 * permanence while it ran (#334). The owner alone sees them all.
 */

/** A time a member was an active manager: from taking the role to leaving it, or the permanence's end. */
export type ManagedSpan = {from: Date; to: Date};

export type HistoryViewer = {userId: string; isOwner: boolean; managed: ManagedSpan[]};

export type EndedTicket = {assignedUserId: string | null; createdAt: Date; updatedAt: Date};

export function mayOpenEndedTicket(viewer: HistoryViewer, ticket: EndedTicket): boolean {
    if (viewer.isOwner) return true;
    if (ticket.assignedUserId && ticket.assignedUserId === viewer.userId) return true;
    // Managing at some point between its opening and its end
    return viewer.managed.some(s => s.from <= ticket.updatedAt && s.to >= ticket.createdAt);
}

/**
 * The spans a member managed. Still open (no `until`): up to the permanence's end, as the last
 * managers keep its écoutes only until the next one, and never past now.
 */
export function managedSpans(rows: {since: Date; until: Date | null; event: {end: Date}}[], now = new Date()): ManagedSpan[] {
    return rows.map(r => {
        const end = r.until ?? (r.event.end < now ? r.event.end : now);
        return {from: r.since, to: end};
    });
}

export async function historyViewer(userId: string): Promise<HistoryViewer> {
    const [actor, rows] = await Promise.all([
        getActor(userId),
        prisma.permanenceManager.findMany({where: {userId}, select: {since: true, until: true, event: {select: {end: true}}}}),
    ]);
    return {userId, isOwner: !!actor?.isOwner, managed: managedSpans(rows)};
}
