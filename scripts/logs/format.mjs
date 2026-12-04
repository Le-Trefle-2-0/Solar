/**
 * Reading Solar's logs: a pino line (the API's and the storage service's JSON) becomes one
 * readable line; any other line is kept as it is. Used by run-all.mjs (dev:all, start:all) and
 * view.mjs (pm2's files on the server).
 */

export const LEVELS = {10: 'trace', 20: 'debug', 30: 'info', 40: 'warn', 50: 'error', 60: 'fatal'};
const LEVEL_NUMBER = Object.fromEntries(Object.entries(LEVELS).map(([n, name]) => [name, Number(n)]));

/** pino's own fields, and those every line has: not repeated in the details. */
const KNOWN = new Set(['level', 'time', 'pid', 'hostname', 'msg', 'err', 'reqId', 'v']);

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
export const stripAnsi = (text) => text.replace(ANSI, '');

/** "warn" → 40; a number stays as it is; anything else → 0 (everything shown). */
export function levelNumber(level) {
    if (typeof level === 'number') return level;
    return LEVEL_NUMBER[String(level ?? '').toLowerCase()] ?? 0;
}

/**
 * Parses one line. pm2 (`time: true`) puts its own date in front: "2026-12-04T11:55:53: {…}".
 * @returns {{time?: number, level?: string, text: string, details?: string, stack?: string}}
 */
export function parseLine(raw) {
    const line = stripAnsi(raw).replace(/\r$/, '');
    const start = line.indexOf('{"level":');
    if (start === -1) return {text: line};
    let entry;
    try {
        entry = JSON.parse(line.slice(start));
    } catch {
        return {text: line};
    }
    if (typeof entry !== 'object' || entry === null || typeof entry.level !== 'number') return {text: line};

    const extra = Object.fromEntries(Object.entries(entry).filter(([k]) => !KNOWN.has(k)));
    const err = entry.err;
    return {
        time: typeof entry.time === 'number' ? entry.time : undefined,
        level: LEVELS[entry.level] ?? String(entry.level),
        text: String(entry.msg ?? (err?.message || '')),
        details: Object.keys(extra).length ? JSON.stringify(extra) : undefined,
        stack: err?.stack ? String(err.stack) : undefined,
    };
}

/**
 * "2026-12-04 11:55:53" in local time, the same on screen and in the files; with `ms`,
 * "2026-12-04 11:55:53.012" (the files, to order lines of the same second).
 */
export function timestamp(time = Date.now(), {ms = false} = {}) {
    const d = new Date(time);
    const two = (n) => String(n).padStart(2, '0');
    const date = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
    const clock = `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
    return `${date} ${clock}${ms ? '.' + String(d.getMilliseconds()).padStart(3, '0') : ''}`;
}

/** A line written by fileLine: its level, or undefined ("2026-12-04 11:55:53.012 WARN  …"). */
export function writtenLevel(line) {
    return /^\d{4}-\d{2}-\d{2} [\d:.]+ (TRACE|DEBUG|INFO|WARN|ERROR|FATAL)\b/.exec(line)?.[1];
}

/**
 * The line for a file: the date, the level, the message, then its details (request id, status…),
 * then an error's stack on the next lines. No colours.
 */
export function fileLine(parsed, time = Date.now()) {
    const date = timestamp(parsed.time ?? time, {ms: true});
    const level = parsed.level ? parsed.level.toUpperCase().padEnd(5) + ' ' : '';
    const details = parsed.details ? ' ' + parsed.details : '';
    const stack = parsed.stack ? '\n' + parsed.stack : '';
    return `${date} ${level}${parsed.text}${details}${stack}`;
}
