"use server";

import {revalidatePath} from "next/cache";
import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {getFileMeta} from "@/lib/storageClient";
import {
    type BugKind, type BugReportInput, type BugStatus, type BugUrgency, bugPriority, cleanBugReport, DAILY_LIMIT,
    isBugKind, isBugStatus, isBugUrgency, SCREENSHOT_MAX_BYTES, SCREENSHOT_TYPES,
} from "@/lib/bug-reports";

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
            kind: report.kind,
            urgency: report.urgency,
            priority: bugPriority(report.kind, report.urgency),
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

/**
 * Administration › Système › Problèmes signalés: where the developer is with a report, and its
 * type or urgency corrected (or given, for the reports sent before the question existed).
 * The priority follows; RESOLVED keeps who resolved it and when.
 */
export async function updateBugReport(
    id: string,
    changes: {status?: BugStatus; kind?: BugKind | null; urgency?: BugUrgency | null},
): Promise<{ok: true} | {error: string}> {
    const access = await getAccess();
    if (!access || !can(access.permissions, "system.debug")) return {error: "Accès refusé."};
    if (typeof id !== "string" || id.length > 40) return {error: "Signalement introuvable."};
    if (!changes || typeof changes !== "object") return {error: "Modification invalide."};
    const {status, kind, urgency} = changes;
    if (status !== undefined && !isBugStatus(status)) return {error: "Statut inconnu."};
    if (kind !== undefined && kind !== null && !isBugKind(kind)) return {error: "Type inconnu."};
    if (urgency !== undefined && urgency !== null && !isBugUrgency(urgency)) return {error: "Urgence inconnue."};

    const report = await prisma.bugReport.findUnique({where: {id}, select: {kind: true, urgency: true, status: true}});
    if (!report) return {error: "Signalement introuvable."};

    const nextKind = kind === undefined ? report.kind : kind;
    const nextUrgency = urgency === undefined ? report.urgency : urgency;
    const resolution = status === undefined || status === report.status ? {}
        : status === "RESOLVED" ? {resolvedAt: new Date(), resolvedById: access.userId}
            : {resolvedAt: null, resolvedById: null};
    await prisma.bugReport.update({
        where: {id},
        data: {
            ...(status !== undefined && {status}),
            kind: nextKind,
            urgency: nextUrgency,
            priority: bugPriority(nextKind, nextUrgency),
            ...resolution,
        },
    });
    revalidatePath("/app/admin/bugs");
    revalidatePath(`/app/admin/bugs/${id}`);
    return {ok: true};
}
