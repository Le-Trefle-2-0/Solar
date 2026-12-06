"use server";

import {revalidatePath} from "next/cache";
import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {getFileMeta} from "@/lib/storageClient";
import {type BugReportInput, cleanBugReport, DAILY_LIMIT, SCREENSHOT_MAX_BYTES, SCREENSHOT_TYPES} from "@/lib/bug-reports";

const DAY = 24 * 60 * 60 * 1000;

/** Paramètres › Signaler un problème: any signed-in member */
export async function sendBugReport(input: BugReportInput): Promise<{ok: true} | {error: string}> {
    const access = await getAccess();
    if (!access) return {error: "Votre session a expiré : reconnectez-vous."};

    const clean = cleanBugReport(input);
    if (!clean.ok) return {error: clean.error};
    const {report} = clean;

    const today = await prisma.bugReport.count({where: {userId: access.userId, createdAt: {gte: new Date(Date.now() - DAY)}}});
    if (today >= DAILY_LIMIT) return {error: "Vous avez déjà envoyé beaucoup de signalements aujourd'hui : réessayez demain, ou écrivez à un·e référent·e."};

    // Only images this member uploaded themself
    for (const id of report.screenshots) {
        const meta = await getFileMeta(id).catch(() => null);
        if (!meta || meta.uploadedById !== access.userId || !SCREENSHOT_TYPES.has(meta.mime) || meta.size > SCREENSHOT_MAX_BYTES) {
            return {error: "Une capture d'écran n'a pas pu être jointe : réessayez de l'ajouter."};
        }
    }

    await prisma.bugReport.create({
        data: {
            userId: access.userId,
            description: report.description,
            page: report.page,
            context: JSON.stringify(report.context),
            screenshots: report.screenshots,
            clientLogs: report.logs ? JSON.stringify(report.logs) : null,
        },
    });
    revalidatePath("/app/admin/bugs");
    return {ok: true};
}

/** Administration › Système › Problèmes signalés: marked as dealt with, or opened again */
export async function setBugReportResolved(id: string, resolved: boolean): Promise<{ok: true} | {error: string}> {
    const access = await getAccess();
    if (!access || !can(access.permissions, "system.debug")) return {error: "Accès refusé."};
    if (typeof id !== "string" || id.length > 40) return {error: "Signalement introuvable."};
    const updated = await prisma.bugReport.updateMany({
        where: {id},
        data: resolved ? {resolvedAt: new Date(), resolvedById: access.userId} : {resolvedAt: null, resolvedById: null},
    });
    if (updated.count === 0) return {error: "Signalement introuvable."};
    revalidatePath("/app/admin/bugs");
    revalidatePath(`/app/admin/bugs/${id}`);
    return {ok: true};
}
