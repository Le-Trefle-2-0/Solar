#!/usr/bin/env node
/**
 * Starts Solar's services together (npm run dev:all / start:all), each one's output apart:
 *
 *   - on screen, every line names its service in a column of its own, with the time, and the
 *     API's JSON written as a readable line (level, message);
 *   - in logs/<dev|start>/<service>.log, that service alone, with the date and every detail
 *     (request id, status, stack), and in logs/<dev|start>/all.log everything in order. The
 *     previous run is kept beside it as <service>.prev.log.
 *
 * Options (after "--": npm run dev:all -- --only api,web):
 *   --only api,web   start these services only
 *   --hide bot,ws    start them all, but leave these off the screen (still in their files)
 *
 * A service that stops does not stop the others (tsx restarts on its own in dev): Ctrl+C stops
 * them all. On the server, pm2 runs them and keeps one file per service (scripts/deploy).
 */
import {spawn, spawnSync} from 'node:child_process';
import {createWriteStream, existsSync, mkdirSync, renameSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {fileLine, parseLine, timestamp} from './format.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const SERVICES = [
    {name: 'api', workspace: 'apps/api', color: 34},
    {name: 'ws', workspace: 'websocket-service', color: 35},
    {name: 'voice', workspace: 'apps/voice', color: 32},
    {name: 'storage', workspace: 'apps/storage', color: 33},
    {name: 'bot', workspace: 'apps/bot', color: 36},
    {name: 'web', workspace: 'apps/web', color: 90},
];

const mode = process.argv[2];
if (mode !== 'dev' && mode !== 'start') {
    console.error('Usage: node scripts/logs/run-all.mjs dev|start [--only a,b] [--hide a,b]');
    process.exit(2);
}
const option = (name) => {
    const i = process.argv.indexOf(name);
    return i === -1 ? null : (process.argv[i + 1] ?? '').split(',').map(s => s.trim()).filter(Boolean);
};
const only = option('--only');
const hidden = new Set(option('--hide') ?? []);
const unknown = [...(only ?? []), ...hidden].filter(n => !SERVICES.some(s => s.name === n));
if (unknown.length) {
    console.error(`Unknown service: ${unknown.join(', ')} (known: ${SERVICES.map(s => s.name).join(', ')})`);
    process.exit(2);
}
const services = SERVICES.filter(s => !only || only.includes(s.name));

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code, text) => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
const LEVEL_COLOR = {debug: 90, info: 0, warn: 33, error: 31, fatal: 31};
const width = Math.max(...services.map(s => s.name.length));

const dir = path.join(root, 'logs', mode);
mkdirSync(dir, {recursive: true});
/** The previous run stays readable beside the new one. */
function openLog(name) {
    const file = path.join(dir, `${name}.log`);
    if (existsSync(file)) renameSync(file, path.join(dir, `${name}.prev.log`));
    return createWriteStream(file, {flags: 'a'});
}
const all = openLog('all');

function write(service, raw) {
    const parsed = parseLine(raw);
    if (!parsed.text.trim() && !parsed.stack) return;
    const now = Date.now();
    service.file.write(fileLine(parsed, now) + '\n');
    all.write(fileLine({...parsed, text: `[${service.name}] ${parsed.text}`}, now) + '\n');
    if (hidden.has(service.name)) return;

    const level = parsed.level && parsed.level !== 'info'
        ? paint(LEVEL_COLOR[parsed.level] ?? 0, parsed.level.toUpperCase()) + ' '
        : '';
    const text = parsed.level ? paint(LEVEL_COLOR[parsed.level] ?? 0, parsed.text) : raw.replace(/\r$/, '');
    const stack = parsed.stack ? '\n' + paint(90, parsed.stack) : '';
    const tag = paint(service.color, service.name.padEnd(width));
    process.stdout.write(`${paint(90, timestamp(parsed.time ?? now))} ${tag} │ ${level}${text}${stack}\n`);
}

/** Splits a stream into lines, a chunk being able to end in the middle of one. */
function lines(stream, onLine) {
    let rest = '';
    stream.setEncoding('utf8');
    stream.on('data', chunk => {
        const parts = (rest + chunk).split('\n');
        rest = parts.pop() ?? '';
        for (const part of parts) onLine(part);
    });
    stream.on('end', () => rest && onLine(rest));
}

const children = [];
for (const service of services) {
    service.file = openLog(service.name);
    // One command line: on Windows, npm is a .cmd that only a shell runs (and Node refuses
    // separate arguments with a shell); the names are this file's own, nothing to escape
    const child = spawn(`npm run ${mode} -w ${service.workspace} --silent`, {
        cwd: root,
        shell: true,
        // Its own process group on Unix, so the whole tree stops with it
        detached: process.platform !== 'win32',
        // Colours from the tools (Next.js, tsx) on screen; files are written without them
        env: {...process.env, FORCE_COLOR: color ? '1' : '0'},
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    children.push(child);
    lines(child.stdout, line => write(service, line));
    lines(child.stderr, line => write(service, line));
    child.on('exit', (code, signal) => {
        if (stopping) return;
        write(service, `Stopped (${signal ?? `code ${code}`}): the other services keep running, Ctrl+C stops them all`);
    });
}

console.log(paint(90, `Solar (${mode}): ${services.map(s => s.name).join(', ')}` +
    (hidden.size ? ` (hidden: ${[...hidden].join(', ')})` : '') +
    ` · logs in ${path.relative(process.cwd(), dir) || dir}`));

let stopping = false;
function stop() {
    if (stopping) return;
    stopping = true;
    for (const child of children) {
        if (child.exitCode !== null || !child.pid) continue;
        if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {stdio: 'ignore'});
        else try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
    }
    for (const s of services) s.file?.end();
    all.end(() => process.exit(0));
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
