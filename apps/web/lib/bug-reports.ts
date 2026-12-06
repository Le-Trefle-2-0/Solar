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

export interface BugReportInput {
    description: string;
    screenshots: string[];
    page?: string | null;
    context?: Record<string, string>;
    logs?: ClientLogEntry[] | null;
}

export interface CleanBugReport {
    description: string;
    screenshots: string[];
    page: string | null;
    context: Record<string, string>;
    logs: ClientLogEntry[] | null;
}

/** The report as it will be stored, or what is wrong with it (in French, for the form) */
export function cleanBugReport(input: BugReportInput): {ok: true; report: CleanBugReport} | {ok: false; error: string} {
    const description = typeof input?.description === "string" ? input.description.trim() : "";
    if (description.length < DESCRIPTION_MIN) return {ok: false, error: `Décrivez le problème en quelques mots (au moins ${DESCRIPTION_MIN} caractères).`};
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

    return {ok: true, report: {description, screenshots, page, context, logs}};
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
