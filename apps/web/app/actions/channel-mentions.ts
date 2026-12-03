"use server";

import {z} from "zod";
import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {PUBLIC_CHANNEL_ID, VOLUNTEERS_CHANNEL_ID} from "@/lib/security/channelAccess";
import {type ChannelRef, MAX_RESOLVE} from "@/lib/channel-mentions";
import {chatPermanenceId, resolveChannels} from "@/lib/channel-resolve";
import {isActiveManager, ticketPeople} from "@/lib/security/ticketPeople";

/**
 * Channel mentions ("<#id>", lib/channel-mentions.ts): what the reader may see of each channel,
 * with the same rules as the channel pages themselves (an écoute: app/app/ticket/[id]/page.tsx),
 * and the channels they may mention. Nothing is said of a channel they may not open, not even
 * that it exists: it is "locked".
 */

const idsSchema = z.array(z.string().min(1).max(128)).max(MAX_RESOLVE);

/** What the reader may see of these mentioned channels (at most MAX_RESOLVE at once). */
export async function resolveChannelsAction(ids: string[]): Promise<ChannelRef[]> {
    const access = await getAccess();
    const parsed = idsSchema.safeParse(ids);
    if (!access || !parsed.success) return [];
    return resolveChannels(access, parsed.data);
}

/**
 * The channels the member may mention after "#": the shared chats, the current permanence, and the
 * écoutes they may open (theirs in progress or ending; every open one for the active managers
 * and the trainees in watch mode, #333).
 */
export async function channelDirectoryAction(): Promise<Extract<ChannelRef, {locked: false}>[]> {
    const access = await getAccess();
    if (!access) return [];
    const now = new Date();
    const people = await ticketPeople(now);
    const readAll = isActiveManager(access.userId, access.permissions, people)
        || (can(access.permissions, "tickets.spectate") && people.watcherIds.includes(access.userId));
    const [chatPermanence, tickets] = await Promise.all([
        chatPermanenceId(now),
        prisma.ticket.findMany({
            where: readAll
                ? {statusName: {in: ["waiting", "started"]}, channelId: {not: null}}
                : {
                    channelId: {not: null},
                    OR: [
                        {assignedUserId: access.userId, statusName: {in: ["started", "closed"]}, updatedAt: {gte: new Date(now.getTime() - 3 * 86_400_000)}},
                        {statusName: {in: ["waiting", "started"]}, spectators: {some: {userId: access.userId, status: "approved"}}},
                    ],
                },
            orderBy: {updatedAt: "desc"},
            take: 30,
            select: {channelId: true},
        }),
    ]);
    const ids = [PUBLIC_CHANNEL_ID, VOLUNTEERS_CHANNEL_ID, ...(chatPermanence ? [chatPermanence] : []), ...tickets.map(t => t.channelId!)];
    const refs = await resolveChannels(access, ids.slice(0, MAX_RESOLVE));
    return refs.filter((r): r is Extract<ChannelRef, {locked: false}> => !r.locked);
}
