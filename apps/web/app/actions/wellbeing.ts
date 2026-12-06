"use server";

import prisma from "@/lib/prisma";
import {getAccess} from "@/lib/userPermissions";
import {ACTIVE_DAYS_KEPT, daysUpTo, parisDay, REST_MESSAGE, restReminderDue, STREAK_DAYS} from "@/lib/rest-reminder";

const asDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

/**
 * The member came to Solar today: the date is noted (theirs only, kept 30 days) and, when due, the
 * kind reminder is returned, once (lib/rest-reminder.ts). Called by the app once a day.
 */
export async function dailyCheckInAction(): Promise<{reminder: string | null}> {
    const access = await getAccess();
    if (!access) return {reminder: null};
    const userId = access.userId;
    const now = Date.now();
    const today = parisDay(now);
    await prisma.activeDay.createMany({data: [{userId, day: asDate(today)}], skipDuplicates: true});
    // Older dates are of no use: gone (the API erases everyone's too, every hour)
    await prisma.activeDay.deleteMany({where: {userId, day: {lt: asDate(daysUpTo(today, ACTIVE_DAYS_KEPT).at(-1)!)}}});

    const prefs = await prisma.notificationPreference.findUnique({where: {userId}, select: {restReminder: true, restReminderAt: true}});
    const days = await prisma.activeDay.findMany({
        where: {userId, day: {gte: asDate(daysUpTo(today, STREAK_DAYS).at(-1)!)}},
        select: {day: true},
    });
    const due = restReminderDue({
        enabled: prefs?.restReminder ?? true,
        activeDays: days.map(d => d.day.toISOString().slice(0, 10)),
        today,
        lastShownAt: prefs?.restReminderAt?.getTime() ?? null,
        now,
    });
    if (!due) return {reminder: null};
    // Recorded first: another tab asking at the same moment gets nothing
    const claimed = prefs
        ? await prisma.notificationPreference.updateMany({
            where: {userId, OR: [{restReminderAt: null}, {restReminderAt: prefs.restReminderAt}]},
            data: {restReminderAt: new Date(now)},
        })
        : await prisma.notificationPreference.createMany({data: [{userId, restReminderAt: new Date(now)}], skipDuplicates: true});
    return {reminder: claimed.count ? REST_MESSAGE : null};
}

/** « Ne plus me le rappeler », from the reminder itself */
export async function turnOffRestReminderAction(): Promise<{ok: boolean}> {
    const access = await getAccess();
    if (!access) return {ok: false};
    await prisma.notificationPreference.upsert({
        where: {userId: access.userId},
        create: {userId: access.userId, restReminder: false},
        update: {restReminder: false},
    });
    return {ok: true};
}
