"use server";

import {revalidatePath} from "next/cache";
import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {getFileMeta} from "@/lib/storageClient";
import {
    type BugKind, type BugReportInput, type BugStatus, type BugUrgency, bugPriority, cleanBugReport, DAILY_LIMIT,
    isBugKind, isBugStatus, isBugUrgency, type MemberBugStatus, memberBugStatus, SCREENSHOT_MAX_BYTES, SCREENSHOT_TYPES,
} from "@/lib/bug-reports";
import {compareVersions, currentVersion} from "@/lib/versions";
import {
    canWriteIssues, github, GithubError, githubRepo, type GithubIssue, type GithubMilestone, ISSUE_BODY_MAX, ISSUE_TITLE_MAX, issueBody,
    labelsFor, parseIssueRef,
} from "@/lib/github";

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

/** The developer's issues: only those who triage reports (system.debug) */
async function triager() {
    const access = await getAccess();
    return access && can(access.permissions, "system.debug") ? access : null;
}

/** GitHub's error, in words for the developer */
function githubFailure(e: unknown): {error: string} {
    if (e instanceof GithubError) {
        if (e.status === 401 || e.status === 403) return {error: "GitHub refuse l'accès : vérifiez GITHUB_ISSUES_TOKEN (droits Issues en écriture sur le dépôt)."};
        if (e.status === 404) return {error: "Introuvable sur GitHub."};
        if (e.status === 410) return {error: "Les issues sont désactivées sur ce dépôt."};
        if (e.status === 422) return {error: "GitHub refuse ces données (jalon ou label invalide)."};
    }
    return {error: "GitHub ne répond pas : réessayez dans un moment."};
}

/** The open milestones, for the issue form (« Release 1.1.0 ») */
export async function listIssueMilestones(): Promise<{milestones: Array<{number: number; title: string}>} | {error: string}> {
    if (!await triager()) return {error: "Accès refusé."};
    try {
        const list = await github<GithubMilestone[]>("/milestones?state=open&sort=due_on&per_page=50", {revalidate: 60});
        return {milestones: list.map(m => ({number: m.number, title: m.title}))};
    } catch (e) {
        return githubFailure(e);
    }
}

/** What Solar keeps of the issue a report is linked to; the API reads it again later (lib/bugReportSync.ts) */
async function linkTo(id: string, issue: GithubIssue, status: BugStatus) {
    await prisma.bugReport.update({
        where: {id},
        data: {
            githubIssue: issue.number,
            githubTitle: issue.title.slice(0, 300),
            githubState: issue.state,
            githubMilestone: issue.milestone?.title.slice(0, 100) ?? null,
            // Never read by the API yet: it tells the member at its next pass
            githubCheckedAt: null,
            // Taken up: no longer « Nouveau »
            ...(status === "NEW" ? {status: "PLANNED"} : {}),
        },
    });
    revalidatePath("/app/admin/bugs");
    revalidatePath(`/app/admin/bugs/${id}`);
}

/**
 * « Créer une issue GitHub »: the issue holds only what the developer wrote in the form (the
 * repository is public), and the report follows it from then on.
 */
export async function createBugIssue(
    id: string,
    input: {title: string; body: string; milestone: number | null; roadmap: boolean},
): Promise<{ok: true; number: number; url: string} | {error: string}> {
    if (!await triager()) return {error: "Accès refusé."};
    if (!canWriteIssues()) return {error: "GITHUB_ISSUES_TOKEN n'est pas configuré sur le serveur."};
    if (typeof id !== "string" || id.length > 40) return {error: "Signalement introuvable."};
    const title = typeof input?.title === "string" ? input.title.trim() : "";
    const body = typeof input?.body === "string" ? input.body : "";
    if (title.length < 5) return {error: "Donnez un titre à l'issue."};
    if (title.length > ISSUE_TITLE_MAX) return {error: `Titre trop long (${ISSUE_TITLE_MAX} caractères au plus).`};
    if (body.length > ISSUE_BODY_MAX) return {error: "Description trop longue."};
    const milestone = input.milestone === null || input.milestone === undefined ? null : Number(input.milestone);
    if (milestone !== null && (!Number.isInteger(milestone) || milestone <= 0)) return {error: "Jalon invalide."};

    const report = await prisma.bugReport.findUnique({where: {id}, select: {kind: true, status: true, githubIssue: true}});
    if (!report) return {error: "Signalement introuvable."};
    if (report.githubIssue) return {error: `Déjà lié à l'issue #${report.githubIssue}.`};

    let issue: GithubIssue;
    try {
        issue = await github<GithubIssue>("/issues", {
            method: "POST",
            body: {
                title,
                body: issueBody(body, id),
                labels: labelsFor(report.kind, !!input.roadmap),
                ...(milestone ? {milestone} : {}),
            },
        });
    } catch (e) {
        return githubFailure(e);
    }
    await linkTo(id, issue, report.status);
    return {ok: true, number: issue.number, url: issue.html_url};
}

/** « Lier à une issue existante »: several reports of the same problem follow one issue */
export async function linkBugIssue(id: string, ref: string): Promise<{ok: true; number: number} | {error: string}> {
    if (!await triager()) return {error: "Accès refusé."};
    if (typeof id !== "string" || id.length > 40) return {error: "Signalement introuvable."};
    const number = typeof ref === "string" ? parseIssueRef(ref) : null;
    if (!number) return {error: "Donnez le numéro de l'issue (#123) ou son adresse."};
    const report = await prisma.bugReport.findUnique({where: {id}, select: {status: true}});
    if (!report) return {error: "Signalement introuvable."};
    let issue: GithubIssue;
    try {
        issue = await github<GithubIssue>(`/issues/${number}`);
    } catch (e) {
        return githubFailure(e);
    }
    if (issue.pull_request) return {error: `#${number} est une pull request, pas une issue.`};
    await linkTo(id, issue, report.status);
    return {ok: true, number};
}

/** « Délier »: the report no longer follows the issue (the issue itself stays on GitHub) */
export async function unlinkBugIssue(id: string): Promise<{ok: true} | {error: string}> {
    if (!await triager()) return {error: "Accès refusé."};
    if (typeof id !== "string" || id.length > 40) return {error: "Signalement introuvable."};
    await prisma.bugReport.update({
        where: {id},
        data: {githubIssue: null, githubTitle: null, githubState: null, githubMilestone: null, githubCheckedAt: null, fixedIn: null},
    }).catch(() => null);
    revalidatePath("/app/admin/bugs");
    revalidatePath(`/app/admin/bugs/${id}`);
    return {ok: true};
}

export interface MyBugReport {
    id: string;
    createdAt: string;
    excerpt: string;
    kind: BugKind | null;
    status: MemberBugStatus;
    issue: {number: number; url: string} | null;
}

const EXCERPT = 140;

/** Paramètres › Signaler un problème › Mes signalements: the member's own reports, newest first */
export async function myBugReports(): Promise<{reports: MyBugReport[]} | {error: string}> {
    const access = await getAccess();
    if (!access) return {error: "Votre session a expiré : reconnectez-vous."};
    const rows = await prisma.bugReport.findMany({
        where: {userId: access.userId},
        orderBy: {createdAt: "desc"},
        take: 30,
        select: {id: true, createdAt: true, description: true, kind: true, status: true, githubIssue: true, githubMilestone: true, fixedIn: true},
    });
    const current = currentVersion();
    return {
        reports: rows.map(r => {
            const text = r.description.replace(/\s+/g, " ").trim();
            return {
                id: r.id,
                createdAt: r.createdAt.toISOString(),
                excerpt: text.length > EXCERPT ? `${text.slice(0, EXCERPT - 1)}…` : text,
                kind: r.kind,
                status: memberBugStatus(r, current, compareVersions),
                issue: r.githubIssue ? {number: r.githubIssue, url: `https://github.com/${githubRepo()}/issues/${r.githubIssue}`} : null,
            };
        }),
    };
}
