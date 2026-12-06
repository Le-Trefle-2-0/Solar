"use server";

import {z} from "zod";
import prisma from "@/lib/prisma";
import {getAccess} from "@/lib/userPermissions";
import {broadcast} from "@/lib/broadcast";
import {MAX_PRESENCE_MINUTES, type Presence} from "@/lib/presence";
import {ON_DUTY_EARLY_MS, quietPreferencesOf, scheduledQuietUntil} from "@/lib/quiet-time";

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

/**
 * The statuses other than online in force, by member id (everyone else is online): chosen by hand,
 * or Ne pas déranger from a member's quiet hours or day off (lib/quiet-time.ts), unless one of
 * their permanences is on. Never "outside their permanences": that choice is theirs only.
 */
export async function listPresencesAction(): Promise<Record<string, Presence>> {
    const access = await getAccess();
    if (!access) return {};
    const now = Date.now();
    const at = new Date(now);
    const soon = new Date(now + ON_DUTY_EARLY_MS);
    const [rows, prefs, registered, present] = await Promise.all([
        prisma.user.findMany({
            where: {presence: {not: null}, presenceUntil: {gt: at}},
            select: {id: true, presence: true, presenceUntil: true},
        }),
        prisma.notificationPreference.findMany({select: {userId: true, quietHours: true, quietStart: true, quietEnd: true, daysOff: true}}),
        prisma.eventRegistration.findMany({
            where: {status: "confirmed", roleSlot: {event: {cancelledAt: null, start: {lte: soon}, end: {gt: at}}}},
            select: {userId: true},
        }),
        prisma.permanencePresence.findMany({
            where: {leftAt: null, event: {cancelledAt: null, start: {lte: soon}, end: {gt: at}}},
            select: {userId: true},
        }),
    ]);
    const presences: Record<string, Presence> = {};
    // Scheduled first: a status chosen by hand wins over it
    const onDuty = new Set([...registered, ...present].map(r => r.userId));
    const stored = new Map(prefs.map(p => [p.userId, p]));
    const scheduledFor = (row: Parameters<typeof quietPreferencesOf>[0]): Presence | null => {
        const quiet = quietPreferencesOf(row);
        const until = scheduledQuietUntil(quiet, now);
        return until ? {status: "dnd", until} : null;
    };
    // Members who never saved their choices have the default quiet hours: one answer for them all
    const byDefault = scheduledFor(null);
    if (byDefault) {
        const everyone = await prisma.user.findMany({where: {OR: [{banned: null}, {banned: false}]}, select: {id: true}});
        for (const {id} of everyone) if (!stored.has(id) && !onDuty.has(id)) presences[id] = byDefault;
    }
    for (const [userId, row] of stored) {
        if (onDuty.has(userId)) continue;
        const scheduled = scheduledFor(row);
        if (scheduled) presences[userId] = scheduled;
    }
    for (const row of rows) {
        if (row.presence !== "idle" && row.presence !== "dnd") continue;
        presences[row.id] = {status: row.presence, until: row.presenceUntil?.getTime() ?? null};
    }
    return presences;
}
