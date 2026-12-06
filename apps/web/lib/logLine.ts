/**
 * One line of a service's log, as the Système page shows it. Three shapes are read:
 * - pino's JSON (the API, the storage service), alone or after pm2's date ("2026-12-04T11:55:53: {…}");
 * - a line written by scripts/logs/run-all.mjs in development ("2026-12-04 11:55:53.012 WARN  …");
 * - any other line, after pm2's date or not, kept as it is.
 * The same reading as scripts/logs/format.mjs (the command-line viewer), for the web app.
 */

export const LOG_LEVELS = ["trace", "debug", "info", "warn", "error", "fatal"] as const;
export type LogLevel = typeof LOG_LEVELS[number];

const PINO_LEVELS: Record<number, LogLevel> = {10: "trace", 20: "debug", 30: "info", 40: "warn", 50: "error", 60: "fatal"};
/** pino's own fields, and those every line has: not repeated in the details */
const KNOWN = new Set(["level", "time", "pid", "hostname", "msg", "err", "reqId", "v"]);

export interface LogLine {
    /** Milliseconds, when the line says */
    time?: number;
    level?: LogLevel;
    text: string;
    details?: string;
    stack?: string;
    /** pm2's error file: what the service wrote to stderr */
    stderr?: boolean;
}

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
const PM2_DATE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?): ?/;
const WRITTEN = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,3})?) {1,2}(?:(TRACE|DEBUG|INFO|WARN|ERROR|FATAL) +)?/;

/** The rank of a level, to keep a level and those above it; 0 without a level */
export const levelRank = (level?: string) => level ? LOG_LEVELS.indexOf(level as LogLevel) + 1 : 0;

export function parseLogLine(raw: string): LogLine {
    let line = raw.replace(ANSI, "").replace(/\r$/, "");
    let time: number | undefined;

    const pm2 = PM2_DATE.exec(line);
    if (pm2) {
        const t = Date.parse(pm2[1]);
        if (!Number.isNaN(t)) time = t;
        line = line.slice(pm2[0].length);
    }

    const start = line.indexOf('{"level":');
    if (start !== -1) {
        try {
            const entry = JSON.parse(line.slice(start)) as Record<string, unknown>;
            if (typeof entry.level === "number") {
                const extra = Object.fromEntries(Object.entries(entry).filter(([k]) => !KNOWN.has(k)));
                const err = entry.err as {message?: string; stack?: string} | undefined;
                return {
                    time: typeof entry.time === "number" ? entry.time : time,
                    level: PINO_LEVELS[entry.level] ?? "info",
                    text: String(entry.msg ?? err?.message ?? ""),
                    details: Object.keys(extra).length ? JSON.stringify(extra) : undefined,
                    stack: err?.stack ? String(err.stack) : undefined,
                };
            }
        } catch {
            // Not JSON after all: the line as it is
        }
    }

    const written = WRITTEN.exec(line);
    if (written) {
        const t = Date.parse(written[1].replace(" ", "T"));
        return {
            time: Number.isNaN(t) ? time : t,
            level: written[2]?.toLowerCase() as LogLevel | undefined,
            text: line.slice(written[0].length),
        };
    }
    return {time, text: line};
}

/**
 * Lines that continue the one before (an error's stack, a multi-line message) are joined to it,
 * so that filtering keeps them together.
 */
export function joinContinuations(lines: LogLine[]): LogLine[] {
    const out: LogLine[] = [];
    for (const l of lines) {
        const prev = out[out.length - 1];
        // An indented line without its own date: "    at f (a.js:1:1)", the rest of a message
        const continues = prev && l.time === undefined && !l.level && /^\s/.test(l.text);
        if (continues) prev.stack = prev.stack ? `${prev.stack}\n${l.text}` : l.text;
        else if (l.text.trim() || l.stack) out.push(l);
    }
    return out;
}

/** The kept lines: from a level up, holding the words searched (message, details or stack) */
export function filterLogLines(lines: LogLine[], {level, query}: {level?: LogLevel; query?: string}): LogLine[] {
    const min = levelRank(level);
    const q = query?.trim().toLowerCase();
    return lines.filter(l => {
        // A line without a level (plain output) counts as info
        if (min && (levelRank(l.level) || levelRank("info")) < min) return false;
        if (q && ![l.text, l.details, l.stack].some(v => v?.toLowerCase().includes(q))) return false;
        return true;
    });
}

/** A line as text, for a download: date, level, message, details, stack */
export function logLineText(l: LogLine): string {
    const date = l.time !== undefined ? new Date(l.time).toISOString() + " " : "";
    const level = l.level ? l.level.toUpperCase().padEnd(5) + " " : "";
    return `${date}${level}${l.text}${l.details ? " " + l.details : ""}${l.stack ? "\n" + l.stack : ""}`;
}
