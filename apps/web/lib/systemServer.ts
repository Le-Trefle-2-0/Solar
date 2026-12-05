import {open, stat} from "fs/promises";
import os from "os";
import path from "path";
import prisma from "@/lib/prisma";
import {getApiBase} from "@/lib/api";
import {storageFetch} from "@/lib/storageClient";
import {joinContinuations, type LogLine, parseLogLine} from "@/lib/logLine";

/**
 * Server side of Administration › Système: the services' logs, their state, the diagnostics.
 * Routes and server components holding system.debug only.
 */

export const SYSTEM_SERVICES = [
    {id: "api", label: "API"},
    {id: "web", label: "Site"},
    {id: "ws", label: "Temps réel"},
    {id: "voice", label: "Vocal"},
    {id: "storage", label: "Stockage"},
    {id: "bot", label: "Bot Discord"},
] as const;

export type SystemServiceId = typeof SYSTEM_SERVICES[number]["id"];

export const isSystemService = (v: unknown): v is SystemServiceId =>
    typeof v === "string" && SYSTEM_SERVICES.some(s => s.id === v);

/** How much of the end of each file is read: the latest lines, without loading rotated giants */
const TAIL_BYTES = 2 * 1024 * 1024;

/**
 * A service's log files. On a server, pm2's (~/.pm2/logs, scripts/deploy): what it wrote, and its
 * error output apart. In development, those of npm run dev:all or start:all (logs/<dev|start>).
 */
async function logFiles(service: SystemServiceId): Promise<{file: string; stderr: boolean}[]> {
    const pm2 = path.join(process.env.PM2_HOME || path.join(os.homedir(), ".pm2"), "logs");
    const onServer = [
        {file: path.join(pm2, `solar-${service}-out.log`), stderr: false},
        {file: path.join(pm2, `solar-${service}-error.log`), stderr: true},
    ];
    const existing = await Promise.all(onServer.map(f => stat(f.file).then(() => f, () => null)));
    const found = existing.filter((f): f is {file: string; stderr: boolean} => !!f);
    if (found.length) return found;

    // The web app runs in apps/web: the repository's logs/ is two levels up
    const root = path.resolve(process.cwd(), "..", "..", "logs");
    const local = await Promise.all(["dev", "start"].map(async mode => {
        const file = path.join(root, mode, `${service}.log`);
        return stat(file).then(s => ({file, stderr: false, mtime: s.mtimeMs}), () => null);
    }));
    const latest = local.filter(f => !!f).sort((a, b) => b!.mtime - a!.mtime)[0];
    return latest ? [{file: latest.file, stderr: false}] : [];
}

/** The last part of a file, cut at a line start */
async function tail(file: string): Promise<string[]> {
    const handle = await open(file, "r");
    try {
        const {size} = await handle.stat();
        const length = Math.min(size, TAIL_BYTES);
        const buffer = Buffer.alloc(length);
        await handle.read(buffer, 0, length, size - length);
        const lines = buffer.toString("utf8").split("\n");
        if (size > length) lines.shift();
        return lines;
    } finally {
        await handle.close();
    }
}

/** The latest lines of a service, oldest first, its files merged in time order */
export async function serviceLogs(service: SystemServiceId): Promise<{lines: LogLine[]; files: string[]}> {
    const files = await logFiles(service);
    const all: LogLine[] = [];
    for (const {file, stderr} of files) {
        const lines = joinContinuations((await tail(file)).map(parseLogLine));
        all.push(...lines.map(l => stderr ? {...l, stderr: true} : l));
    }
    if (files.length > 1) {
        // Stable: lines without a date stay after the one before them
        let last = 0;
        const dated = all.map(l => ({l, t: (last = l.time ?? last)}));
        dated.sort((a, b) => a.t - b.t);
        return {lines: dated.map(d => d.l), files: files.map(f => f.file)};
    }
    return {lines: all, files: files.map(f => f.file)};
}

export interface ServiceCheck {
    id: string;
    label: string;
    ok: boolean;
    ms: number | null;
    detail?: string;
}

async function timed(id: string, label: string, run: () => Promise<string | void>): Promise<ServiceCheck> {
    const start = performance.now();
    try {
        const detail = await run();
        return {id, label, ok: true, ms: Math.round(performance.now() - start), detail: detail || undefined};
    } catch (e) {
        return {id, label, ok: false, ms: null, detail: e instanceof Error ? e.message.slice(0, 200) : "Erreur"};
    }
}

async function health(base: string) {
    const res = await fetch(`${base.replace(/\/$/, "")}/health`, {cache: "no-store", signal: AbortSignal.timeout(4000)});
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/** Each service answering (and how fast), the database, and what the configuration leaves off */
export async function systemStatus() {
    const checks = await Promise.all([
        timed("db", "Base de données", async () => {
            await prisma.$queryRaw`SELECT 1`;
        }),
        timed("api", "API", () => health(getApiBase())),
        timed("ws", "Temps réel", () => health(process.env.WS_INTERNAL_URL || process.env.NEXT_PUBLIC_WS_URL || "http://localhost:5000")),
        timed("voice", "Vocal", () => health(process.env.VOICE_INTERNAL_URL || "http://localhost:3003")),
        // No /health there, and every request carries its secret: any answer but a refusal or a
        // failure means it is up (404 for this path)
        timed("storage", "Stockage", async () => {
            const res = await storageFetch("/health", {signal: AbortSignal.timeout(4000)});
            if (res.status === 401) throw new Error("secret refusé (STORAGE_SECRET)");
            if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
        }),
    ]);
    const memory = process.memoryUsage();
    return {
        version: process.env.NEXT_PUBLIC_APP_VERSION || "?",
        commit: process.env.NEXT_PUBLIC_COMMIT || null,
        buildTime: process.env.NEXT_PUBLIC_BUILD_TIME || null,
        environment: process.env.NODE_ENV || "?",
        node: process.version,
        host: os.hostname(),
        /** The site's own process */
        uptimeSeconds: Math.round(process.uptime()),
        memoryMb: Math.round(memory.rss / 1024 / 1024),
        systemLoad: os.loadavg().map(n => Math.round(n * 100) / 100),
        systemMemory: {freeMb: Math.round(os.freemem() / 1024 / 1024), totalMb: Math.round(os.totalmem() / 1024 / 1024)},
        checks,
        configuration: [
            {label: "Envoi d'e-mails (Resend)", on: !!process.env.RESEND_API_KEY},
            {label: "Supervision (New Relic)", on: !!process.env.NEW_RELIC_LICENSE_KEY},
            {label: "Paiements HelloAsso", on: !!process.env.HELLOASSO_CLIENT_ID},
        ],
        checkedAt: new Date().toISOString(),
    };
}

export type SystemStatus = Awaited<ReturnType<typeof systemStatus>>;
