/**
 * What the app logged in this browser, for a bug report (Paramètres › Signaler un problème): the
 * console (debug, log, info, warn, error), uncaught errors, failed requests, the connection lost
 * and back, and the pages visited. Kept for the tab (sessionStorage: a reload keeps them), sent
 * only when the member agrees in the report's form.
 *
 * Installed once per tab by components/client-log-recorder.tsx.
 */

export type ClientLogLevel = "debug" | "log" | "info" | "warn" | "error" | "network" | "navigation";

export const CLIENT_LOG_LEVELS: readonly ClientLogLevel[] = ["debug", "log", "info", "warn", "error", "network", "navigation"];

export interface ClientLogEntry {
    /** ISO time */
    at: string;
    level: ClientLogLevel;
    message: string;
}

/** Lines kept: the oldest go first */
export const MAX_ENTRIES = 2000;
/** Characters kept of one line */
export const MAX_MESSAGE = 2000;
/** What a report sends at most (a server action takes 1 MB): the newest lines that fit */
export const MAX_SENT_CHARS = 700_000;

const STORAGE_KEY = "solar.clientLog";
const SAVE_AFTER_MS = 1000;

const entries: ClientLogEntry[] = [];
let installed = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

/** One value of a console call as text: errors with their stack, objects as JSON */
export function describe(value: unknown): string {
    if (typeof value === "string") return value;
    if (value instanceof Error) return value.stack || `${value.name}: ${value.message}`;
    if (value === undefined) return "undefined";
    try {
        const seen = new WeakSet<object>();
        return JSON.stringify(value, (_key, v) => {
            if (typeof v === "object" && v !== null) {
                if (seen.has(v)) return "[circulaire]";
                seen.add(v);
            }
            return typeof v === "bigint" ? v.toString() : v;
        }) ?? String(value);
    } catch {
        return String(value);
    }
}

function save() {
    if (saveTimer || typeof sessionStorage === "undefined") return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        try {
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
        } catch {
            // Full or refused: the lines stay in memory
        }
    }, SAVE_AFTER_MS);
}

export function record(level: ClientLogLevel, values: unknown[]): void {
    let message = values.map(describe).join(" ");
    if (message.length > MAX_MESSAGE) message = `${message.slice(0, MAX_MESSAGE)}…`;
    entries.push({at: new Date().toISOString(), level, message});
    if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
    save();
}

/** The lines, oldest first; with a budget, the newest that fit in it */
export function clientLogs(maxChars = Infinity): ClientLogEntry[] {
    if (maxChars === Infinity) return entries.slice();
    let size = 0;
    let from = entries.length;
    while (from > 0) {
        const e = entries[from - 1];
        size += e.message.length + 60;
        if (size > maxChars) break;
        from--;
    }
    return entries.slice(from);
}

/** The last page visited outside the settings: where the problem most likely was */
export function lastPageBefore(prefix: string): string | null {
    for (let i = entries.length - 1; i >= 0; i--) {
        const e = entries[i];
        if (e.level === "navigation" && !e.message.startsWith(prefix)) return e.message;
    }
    return null;
}

/** An address without its query (tokens, search terms): origin and path */
export function bareUrl(input: string): string {
    try {
        const url = new URL(input, typeof location === "undefined" ? "http://localhost" : location.href);
        return typeof location !== "undefined" && url.origin === location.origin ? url.pathname : `${url.origin}${url.pathname}`;
    } catch {
        return input.split("?")[0].slice(0, 200);
    }
}

/** Wraps the console and fetch, listens for errors and the connection; everything works as before */
export function installClientLog(): void {
    if (installed || typeof window === "undefined") return;
    installed = true;

    // The lines of this tab before a reload
    try {
        const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "[]") as ClientLogEntry[];
        if (Array.isArray(saved)) entries.push(...saved.slice(-MAX_ENTRIES));
    } catch {
        // Nothing usable
    }
    record("info", [`— page chargée : ${location.pathname} —`]);

    for (const level of ["debug", "log", "info", "warn", "error"] as const) {
        const original = console[level].bind(console);
        console[level] = (...values: unknown[]) => {
            try {
                record(level, values);
            } catch {
                // Never in the way of the page
            }
            original(...values);
        };
    }

    window.addEventListener("error", event => {
        // A script, image or style that failed to load
        const target = event.target as (Element & {src?: string; href?: string}) | null;
        if (target && target !== (window as unknown as EventTarget) && target instanceof Element) {
            record("network", [`Échec de chargement : <${target.tagName.toLowerCase()}> ${bareUrl(target.src || target.href || "")}`]);
            return;
        }
        record("error", [event.error ?? `${event.message} (${event.filename}:${event.lineno}:${event.colno})`]);
    }, true);
    window.addEventListener("unhandledrejection", event => {
        record("error", ["Promesse rejetée sans traitement :", event.reason]);
    });
    window.addEventListener("offline", () => record("network", ["Connexion perdue (hors ligne)"]));
    window.addEventListener("online", () => record("network", ["Connexion rétablie"]));
    document.addEventListener("visibilitychange", () => record("info", [`Onglet ${document.visibilityState === "visible" ? "affiché" : "masqué"}`]));

    // Requests that fail or answer an error: method, address without its query, status, time taken
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const started = performance.now();
        const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
        const url = bareUrl(input instanceof Request ? input.url : String(input));
        try {
            const response = await originalFetch(input, init);
            if (!response.ok) record("network", [`${method} ${url} → ${response.status} ${response.statusText} (${Math.round(performance.now() - started)} ms)`]);
            return response;
        } catch (e) {
            if (!(e instanceof DOMException && e.name === "AbortError")) {
                record("network", [`${method} ${url} → échec (${Math.round(performance.now() - started)} ms) :`, e]);
            }
            throw e;
        }
    };
}
