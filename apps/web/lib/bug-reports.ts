/**
 * Bug reports (Paramètres › Signaler un problème → Administration › Système › Problèmes signalés):
 * what a report may hold, checked on the server before it is stored.
 */

import {isFileId} from "@/lib/security/fileAccess";
import type {ClientLogEntry} from "@/lib/client-log";
import {CLIENT_LOG_LEVELS, MAX_ENTRIES, MAX_MESSAGE, MAX_SENT_CHARS} from "@/lib/client-log";

export const DESCRIPTION_MIN = 10;
export const DESCRIPTION_MAX = 5000;
export const MAX_SCREENSHOTS = 5;
export const SCREENSHOT_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const SCREENSHOT_MAX_BYTES = 10 * 1024 * 1024;
/** Reports one member may send in a day */
export const DAILY_LIMIT = 10;

const CONTEXT_MAX_KEYS = 20;
const CONTEXT_MAX_VALUE = 300;

/** What a report is about: chosen by the member, required since the question exists */
export const BUG_KINDS = ["BLOCKING", "ANNOYING", "IMPROVEMENT"] as const;
export type BugKind = typeof BUG_KINDS[number];
/** How soon it matters, as the member sees it */
export const BUG_URGENCIES = ["HIGH", "MEDIUM", "LOW"] as const;
export type BugUrgency = typeof BUG_URGENCIES[number];
/** Where the developer is with it */
export const BUG_STATUSES = ["NEW", "IN_PROGRESS", "PLANNED", "DEFERRED", "RESOLVED"] as const;
export type BugStatus = typeof BUG_STATUSES[number];
/** Still to deal with: shown first in the admin list */
export const OPEN_STATUSES: readonly BugStatus[] = ["NEW", "IN_PROGRESS", "PLANNED"];

/** The form's choices: words for volunteers, not for developers */
export const KIND_OPTIONS: Record<BugKind, {label: string; short: string; hint: string}> = {
    BLOCKING: {
        label: "Bug bloquant",
        short: "Bloquant",
        hint: "Impossible d'utiliser une fonctionnalité : un bouton ne répond pas, une page ne s'ouvre pas, une action échoue à chaque fois.",
    },
    ANNOYING: {
        label: "Bug gênant",
        short: "Gênant",
        hint: "Ça marche, mais mal : c'est lent, l'affichage est cassé, il faut s'y reprendre à plusieurs fois.",
    },
    IMPROVEMENT: {
        label: "Proposition d'amélioration",
        short: "Amélioration",
        hint: "Rien n'est cassé, mais une idée rendrait Solar plus simple ou plus pratique.",
    },
};

export const URGENCY_OPTIONS: Record<BugUrgency, {label: string; short: string; hint: string}> = {
    HIGH: {
        label: "Urgent — gêne les écoutes en cours",
        short: "Urgent",
        hint: "Des écoutes sont bloquées ou perturbées en ce moment. Prévenez aussi un·e référent·e.",
    },
    MEDIUM: {
        label: "Important",
        short: "Important",
        hint: "Gêne le travail des bénévoles et mérite d'être corrigé vite, mais les écoutes peuvent continuer.",
    },
    LOW: {
        label: "Peut attendre",
        short: "Peut attendre",
        hint: "Un détail ou un confort : à traiter quand il y aura le temps.",
    },
};

export const STATUS_LABELS: Record<BugStatus, string> = {
    NEW: "Nouveau",
    IN_PROGRESS: "En cours",
    PLANNED: "Planifié",
    DEFERRED: "Refusé / plus tard",
    RESOLVED: "Résolu",
};

const URGENCY_RANK: Record<BugUrgency, number> = {HIGH: 3, MEDIUM: 2, LOW: 1};
const KIND_RANK: Record<BugKind, number> = {BLOCKING: 3, ANNOYING: 2, IMPROVEMENT: 1};

/**
 * The order of the admin list, higher first: the urgency, then the type. Urgent and blocking
 * first (33), "peut attendre" and an improvement last (11). Without an answer (the reports
 * sent before the question existed), the middle of each: 22, the column's default.
 */
export function bugPriority(kind: BugKind | null | undefined, urgency: BugUrgency | null | undefined): number {
    return (urgency ? URGENCY_RANK[urgency] : 2) * 10 + (kind ? KIND_RANK[kind] : 2);
}

export const isBugKind = (v: unknown): v is BugKind => typeof v === "string" && (BUG_KINDS as readonly string[]).includes(v);
export const isBugUrgency = (v: unknown): v is BugUrgency => typeof v === "string" && (BUG_URGENCIES as readonly string[]).includes(v);
export const isBugStatus = (v: unknown): v is BugStatus => typeof v === "string" && (BUG_STATUSES as readonly string[]).includes(v);

/** The admin list's filters, read from the address (anything unknown falls back to the default) */
export interface BugReportFilters {
    /** "open": new, in progress or planned */
    status: BugStatus | "open" | "all";
    /** "none": the reports sent without a type */
    kind: BugKind | "none" | "all";
    urgency: BugUrgency | "none" | "all";
    sort: "priority" | "recent";
}

export function parseBugReportFilters(params: Record<string, string | string[] | undefined>): BugReportFilters {
    const one = (key: string) => {
        const v = params[key];
        return Array.isArray(v) ? v[0] : v;
    };
    const status = one("status");
    const kind = one("kind");
    const urgency = one("urgency");
    return {
        status: isBugStatus(status) || status === "all" ? status : "open",
        kind: isBugKind(kind) || kind === "none" ? kind : "all",
        urgency: isBugUrgency(urgency) || urgency === "none" ? urgency : "all",
        sort: one("sort") === "recent" ? "recent" : "priority",
    };
}

/** The Prisma filter of the admin list */
export function bugReportWhere(f: BugReportFilters) {
    return {
        ...(f.status === "open" ? {status: {in: [...OPEN_STATUSES]}} : f.status === "all" ? {} : {status: f.status}),
        ...(f.kind === "all" ? {} : {kind: f.kind === "none" ? null : f.kind}),
        ...(f.urgency === "all" ? {} : {urgency: f.urgency === "none" ? null : f.urgency}),
    };
}

/** The Prisma order of the admin list: by priority (then newest first), or newest first */
export function bugReportOrder(f: BugReportFilters) {
    return f.sort === "recent"
        ? [{createdAt: "desc" as const}]
        : [{priority: "desc" as const}, {createdAt: "desc" as const}];
}

/** The admin list's address for these filters, the defaults left out */
export function bugReportsHref(f: BugReportFilters, page = 1): string {
    const q = new URLSearchParams();
    if (f.status !== "open") q.set("status", f.status);
    if (f.kind !== "all") q.set("kind", f.kind);
    if (f.urgency !== "all") q.set("urgency", f.urgency);
    if (f.sort !== "priority") q.set("sort", f.sort);
    if (page > 1) q.set("page", String(page));
    const s = q.toString();
    return `/app/admin/bugs${s ? `?${s}` : ""}`;
}

export interface BugReportInput {
    kind: BugKind;
    urgency: BugUrgency;
    description: string;
    screenshots: string[];
    page?: string | null;
    context?: Record<string, string>;
    logs?: ClientLogEntry[] | null;
}

export interface CleanBugReport {
    kind: BugKind;
    urgency: BugUrgency;
    description: string;
    screenshots: string[];
    page: string | null;
    context: Record<string, string>;
    logs: ClientLogEntry[] | null;
}

/** The report as it will be stored, or what is wrong with it (in French, for the form) */
export function cleanBugReport(input: BugReportInput): {ok: true; report: CleanBugReport} | {ok: false; error: string} {
    if (!isBugKind(input?.kind)) return {ok: false, error: "Choisissez le type de signalement : bug bloquant, bug gênant ou proposition d'amélioration."};
    if (!isBugUrgency(input.urgency)) return {ok: false, error: "Choisissez le degré d'urgence."};
    const {kind, urgency} = input;

    const description = typeof input.description === "string" ? input.description.trim() : "";
    if (description.length < DESCRIPTION_MIN) return {ok: false, error: `Décrivez-le en quelques mots (au moins ${DESCRIPTION_MIN} caractères).`};
    if (description.length > DESCRIPTION_MAX) return {ok: false, error: `La description est trop longue (${DESCRIPTION_MAX} caractères au plus).`};

    const screenshots = Array.isArray(input.screenshots) ? input.screenshots : [];
    if (screenshots.length > MAX_SCREENSHOTS) return {ok: false, error: `${MAX_SCREENSHOTS} captures d'écran au plus.`};
    if (!screenshots.every(isFileId) || new Set(screenshots).size !== screenshots.length) return {ok: false, error: "Une capture d'écran est invalide."};

    const page = typeof input.page === "string" && input.page.startsWith("/") && !input.page.startsWith("//")
        ? input.page.slice(0, 500)
        : null;

    const context: Record<string, string> = {};
    if (input.context && typeof input.context === "object") {
        for (const [key, value] of Object.entries(input.context).slice(0, CONTEXT_MAX_KEYS)) {
            if (typeof value === "string" && key.length <= 60) context[key] = value.slice(0, CONTEXT_MAX_VALUE);
        }
    }

    let logs: ClientLogEntry[] | null = null;
    if (Array.isArray(input.logs)) {
        logs = input.logs.slice(-MAX_ENTRIES).flatMap(e => {
            if (!e || typeof e.message !== "string" || typeof e.at !== "string" || !CLIENT_LOG_LEVELS.includes(e.level)) return [];
            const at = new Date(e.at);
            if (Number.isNaN(at.getTime())) return [];
            return [{at: at.toISOString(), level: e.level, message: e.message.slice(0, MAX_MESSAGE + 1)}];
        });
        // The newest lines, within what is stored for one report
        let size = 0;
        let from = logs.length;
        while (from > 0 && (size += logs[from - 1].message.length + 60) <= MAX_SENT_CHARS) from--;
        logs = logs.slice(from);
    }

    return {ok: true, report: {kind, urgency, description, screenshots, page, context, logs}};
}

/** Labels of the context's keys, in the order shown */
export const CONTEXT_LABELS: Record<string, string> = {
    webVersion: "Version du site",
    desktopVersion: "Application de bureau",
    userAgent: "Navigateur",
    platform: "Système",
    screen: "Écran",
    viewport: "Fenêtre",
    language: "Langue",
    theme: "Thème",
    timezone: "Fuseau horaire",
};

/** What a member sees of their own report (Paramètres › Signaler un problème › Mes signalements) */
export interface MemberBugStatus {
    label: string;
    hint: string;
    tone: "new" | "active" | "done" | "aside";
}

/**
 * Where a report is, in words for the member who sent it: the developer's status, and the version
 * its GitHub issue is planned for or fixed in. A fix is « arrive avec la 1.1.0 » until that version
 * is the one in service.
 */
export function memberBugStatus(
    report: {status: BugStatus; githubMilestone: string | null; fixedIn: string | null},
    current: string | null,
    compare: (a: string, b: string) => number,
): MemberBugStatus {
    const planned = report.githubMilestone?.match(/(\d+\.\d+\.\d+)/)?.[1] ?? null;
    switch (report.status) {
        case "NEW":
            return {label: "Reçu", hint: "L'équipe technique va le lire.", tone: "new"};
        case "PLANNED":
            return planned
                ? {label: `Prévu pour la ${planned}`, hint: "Validé : sa correction est prévue dans cette version.", tone: "active"}
                : {label: "Validé", hint: "L'équipe technique le prend en compte.", tone: "active"};
        case "IN_PROGRESS":
            return {label: "En cours", hint: planned ? `En cours de correction, pour la ${planned}.` : "En cours de correction.", tone: "active"};
        case "DEFERRED":
            return {label: "Pas retenu pour l'instant", hint: "Il n'est pas prévu dans les prochaines versions.", tone: "aside"};
        case "RESOLVED":
            if (report.fixedIn && current && compare(report.fixedIn, current) > 0) {
                return {label: `Corrigé, arrive avec la ${report.fixedIn}`, hint: "La correction sera là à la prochaine mise à jour de Solar.", tone: "done"};
            }
            return {label: report.fixedIn ? `Corrigé dans la ${report.fixedIn}` : "Corrigé", hint: "Merci de l'avoir signalé !", tone: "done"};
    }
}
