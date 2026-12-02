"use server";

import {z} from "zod";
import prisma from "@/lib/prisma";
import {getAccess} from "@/lib/userPermissions";
import {broadcast} from "@/lib/broadcast";
import {MAX_PRESENCE_MINUTES, type Presence} from "@/lib/presence";

/**
 * The member's own status (online, idle, do not disturb), for a while (24 h at most); see
 * lib/presence.ts. Others see it live (room-less "userPresence" event, for volunteers only).
 */

const setSchema = z.object({
    status: z.enum(["online", "idle", "dnd"]),
    // Absent and Ne pas déranger always end, 24 h at most; ignored for online
    minutes: z.number().int().min(1).max(MAX_PRESENCE_MINUTES),
}).strict();

export async function setPresenceAction(input: {status: Presence["status"]; minutes: number}): Promise<{presence?: Presence; error?: string}> {
    const access = await getAccess();
    if (!access) return {error: "Unauthorized"};
    const parsed = setSchema.safeParse(input);
    if (!parsed.success) return {error: "Invalid data"};
    const {status, minutes} = parsed.data;
    const online = status === "online";
    const until = online ? null : new Date(Date.now() + minutes * 60_000);
    await prisma.user.update({
        where: {id: access.userId},
        data: {presence: online ? null : status, presenceUntil: until},
    });
    const presence: Presence = {status, until: until?.getTime() ?? null};
    await broadcast(null, "userPresence", {userId: access.userId, ...presence});
    return {presence};
}

/** The statuses other than online still in force, by member id (everyone else is online). */
export async function listPresencesAction(): Promise<Record<string, Presence>> {
    const access = await getAccess();
    if (!access) return {};
    const rows = await prisma.user.findMany({
        where: {presence: {not: null}, presenceUntil: {gt: new Date()}},
        select: {id: true, presence: true, presenceUntil: true},
    });
    const presences: Record<string, Presence> = {};
    for (const row of rows) {
        if (row.presence !== "idle" && row.presence !== "dnd") continue;
        presences[row.id] = {status: row.presence, until: row.presenceUntil?.getTime() ?? null};
    }
    return presences;
}
