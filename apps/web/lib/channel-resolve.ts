import prisma from "@/lib/prisma";
import {can, type Access} from "@/lib/userPermissions";
import {PUBLIC_CHANNEL_ID, VOLUNTEERS_CHANNEL_ID} from "@/lib/security/channelAccess";
import {isDirectChannel} from "@/lib/direct-channel";
import type {ChannelRef} from "@/lib/channel-mentions";

/**
 * What a member may see of channels (lib/channel-mentions.ts): each one's name and page, or
 * "locked", with the same rules as the channel pages themselves (an écoute:
 * app/app/ticket/[id]/page.tsx). Used by the channel mentions and the message links.
 */

const TZ = "Europe/Paris";
/** How long after its end a permanence stays the one "Chat permanence" shows. */
const CHAT_AFTER_END_MS = 2 * 3600_000;

const permanenceName = (start: Date) =>
    `Permanence du ${start.toLocaleDateString("fr-FR", {timeZone: TZ, weekday: "short", day: "numeric", month: "short"}).replace(/\./g, "")}`;

/**
 * The channel the "Chat permanence" page shows (app/app/chat/page.tsx), the only permanence
 * channel anyone reads from the sidebar: the permanence going on, else one ended within 2 hours,
 * else the next one.
 */
export async function chatPermanenceId(now: Date): Promise<string | null> {
    const select = {channelID: true} as const;
    const event = await prisma.event.findFirst({where: {start: {lte: now}, end: {gte: now}, cancelledAt: null}, orderBy: {start: "asc"}, select})
        ?? await prisma.event.findFirst({where: {end: {lte: now, gte: new Date(now.getTime() - CHAT_AFTER_END_MS)}, cancelledAt: null}, orderBy: {end: "desc"}, select})
        ?? await prisma.event.findFirst({where: {start: {gt: now}, cancelledAt: null}, orderBy: {start: "asc"}, select});
    return event?.channelID ?? null;
}

export async function resolveChannels(access: Access, ids: string[]): Promise<ChannelRef[]> {
    const unique = [...new Set(ids)];
    const now = new Date();
    const [tickets, events, directs, chatPermanence] = await Promise.all([
        prisma.ticket.findMany({
            where: {channelId: {in: unique}},
            select: {
                id: true, channelId: true, assignedUserId: true, statusName: true,
                spectators: {where: {userId: access.userId, status: "approved"}, select: {id: true}},
            },
        }),
        prisma.event.findMany({where: {channelID: {in: unique}}, select: {channelID: true, start: true}}),
        prisma.directConversation.findMany({
            where: {channelId: {in: unique.filter(isDirectChannel)}},
            select: {channelId: true, userAId: true, userBId: true},
        }),
        chatPermanenceId(now),
    ]);
    const ticketOf = new Map(tickets.map(t => [t.channelId!, t]));
    const eventOf = new Map(events.map(e => [e.channelID, e]));
    const directOf = new Map(directs.map(d => [d.channelId, d]));
    const others = await prisma.user.findMany({
        where: {id: {in: directs.flatMap(d => (d.userAId === access.userId ? [d.userBId] : d.userBId === access.userId ? [d.userAId] : []))}},
        select: {id: true, name: true, displayUsername: true},
    });
    const nameOf = new Map(others.map(o => [o.id, o.displayUsername || o.name]));

    return unique.map((id): ChannelRef => {
        if (id === PUBLIC_CHANNEL_ID) return {id, locked: false, name: "Discussion BE libre", href: "/app/be"};
        if (id === VOLUNTEERS_CHANNEL_ID) return {id, locked: false, name: "Chat bénévoles", href: "/app/benevoles"};
        const direct = directOf.get(id);
        if (direct) {
            const otherId = direct.userAId === access.userId ? direct.userBId : direct.userBId === access.userId ? direct.userAId : null;
            if (!otherId) return {id, locked: true};
            return {id, locked: false, name: nameOf.get(otherId) ?? "Message privé", href: `/app/messages/${id}`};
        }
        const ticket = ticketOf.get(id);
        if (ticket) {
            const allowed = can(access.permissions, "tickets.read_all")
                || (ticket.assignedUserId === access.userId && can(access.permissions, "tickets.send_message"))
                || (ticket.statusName === "started" && ticket.spectators.length > 0 && can(access.permissions, "tickets.spectate"));
            if (!allowed) return {id, locked: true};
            return {id, locked: false, name: `Écoute ${String(ticket.id).padStart(5, "0")}`, href: `/app/ticket/${id}`};
        }
        const event = eventOf.get(id);
        if (event) {
            // Permanence channels are open to every member; only the current one has a page
            const day = event.start.toLocaleDateString("en-CA", {timeZone: TZ});
            return {id, locked: false, name: permanenceName(event.start), href: id === chatPermanence ? "/app/chat" : `/app/planning?date=${day}`};
        }
        return {id, locked: true};
    });
}

