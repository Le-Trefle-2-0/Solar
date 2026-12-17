import "dotenv/config";
import {DatabaseSync} from "node:sqlite";
import {PrismaClient} from "../generated/prisma";
import {PrismaMariaDb} from "@prisma/adapter-mariadb";
import {pseudonymize, upgradeLegacyHash} from "../apps/api/src/lib/pseudonym";
import {bestOverlap, LEGACY_SOURCE, legacyKey, mapHistoric, mapReport, mapService} from "./old-bot/map.mjs";

/**
 * Imports the old Discord bot's data (Letrefle-bot's database.sqlite) into Solar: its closed
 * écoutes, vigilances and volunteers' availability. What becomes what: scripts/old-bot/map.mjs.
 *
 *   npm run import:old-bot -- --file /path/to/database.sqlite            (shows what it would do)
 *   npm run import:old-bot -- --file /path/to/database.sqlite --apply    (writes it)
 *
 * - Run it on the server, from the folder of the version in service (its .env: DATABASE_URL and
 *   DISCORD_ID_HASH_SECRET, the same secret as the API's, or the pseudonyms will not match).
 * - The file is only read. Stop the old bot first, or copy the file, so it does not change midway.
 * - Volunteers are recognised by the Discord account linked to their Solar account; link them
 *   before importing (Mon compte › Discord), or their écoutes are imported without a volunteer.
 * - Run again: what was imported already is left as it is, only what is new is added.
 */

type Row = Record<string, unknown>;

function parseArgs(argv: string[]) {
    const args = {file: "", apply: false};
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === "--file") args.file = argv[++i] ?? "";
        else if (argv[i] === "--apply") args.apply = true;
        else throw new Error(`Unknown argument: ${argv[i]}`);
    }
    if (!args.file) throw new Error("--file <database.sqlite> is required");
    return args;
}

function readTable(db: DatabaseSync, table: string): Row[] {
    const exists = db.prepare("select 1 from sqlite_master where type = 'table' and name = ?").get(table);
    return exists ? db.prepare(`select * from "${table}" order by id`).all() as Row[] : [];
}

const count = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);

async function main() {
    const {file, apply} = parseArgs(process.argv.slice(2));
    if (!process.env.DISCORD_ID_HASH_SECRET) throw new Error("DISCORD_ID_HASH_SECRET is not set (same value as the API's)");
    const db = new DatabaseSync(file, {readOnly: true});
    const prisma = new PrismaClient({adapter: new PrismaMariaDb(process.env.DATABASE_URL!)});

    try {
        const historics = readTable(db, "historics");
        const reports = readTable(db, "reports");
        const services = readTable(db, "services");
        const open = readTable(db, "tickets");
        console.log(`${file}: ${historics.length} écoutes closes, ${reports.length} vigilances, ${services.length} disponibilités` +
            (open.length ? `, ${open.length} écoute(s) encore ouverte(s) (non importées : les fermer d'abord)` : ""));

        // Volunteers by their linked Discord account
        const accounts = await prisma.account.findMany({where: {providerId: "discord"}, select: {accountId: true, userId: true}});
        const byDiscord = new Map(accounts.map(a => [a.accountId, a.userId]));
        const volunteerOf = (discordId: string) => byDiscord.get(discordId) ?? null;
        const hashes = {upgrade: (h: string) => upgradeLegacyHash(h)!, pseudonymize};

        // What an earlier run imported already
        const done = await prisma.$queryRaw<{k: string}[]>`
            select json_unquote(json_extract(metadata, '$.legacy.key')) as k from ticket
            where json_unquote(json_extract(metadata, '$.legacy.source')) = ${LEGACY_SOURCE}`;
        const doneTickets = new Set(done.map(r => r.k));
        const doneVigilances = new Set((await prisma.vigilance.findMany({where: {id: {startsWith: "legacybot_r"}}, select: {id: true}})).map(v => v.id));
        const donePresences = new Set((await prisma.permanencePresence.findMany({where: {id: {startsWith: "legacybot_s"}}, select: {id: true}})).map(p => p.id));

        // Écoutes
        const tickets = [];
        const ticketSkips = new Map<string, number>();
        const unknownVolunteers = new Set<string>();
        for (const row of historics) {
            if (doneTickets.has(legacyKey(row))) { count(ticketSkips, "déjà importée"); continue; }
            const mapped = mapHistoric(row, {...hashes, volunteerOf});
            if ("skip" in mapped) { count(ticketSkips, mapped.skip); continue; }
            if (mapped.volunteerUnknown) unknownVolunteers.add(String(row.attributed));
            tickets.push(mapped.ticket);
        }

        // Vigilances
        const vigilances = [];
        const vigilanceSkips = new Map<string, number>();
        for (const row of reports) {
            const mapped = mapReport(row, hashes);
            if ("skip" in mapped) { count(vigilanceSkips, mapped.skip); continue; }
            if (doneVigilances.has(mapped.vigilance.id)) { count(vigilanceSkips, "déjà importée"); continue; }
            vigilances.push(mapped.vigilance);
        }

        // Availability, on the permanences of the planning
        const starts = services.map(s => Number(s.startTimestamp)).filter(Number.isFinite);
        const events = starts.length ? await prisma.event.findMany({
            where: {cancelledAt: null, end: {gte: new Date(Math.min(...starts))}},
            select: {id: true, start: true, end: true},
            orderBy: {start: "asc"},
        }) : [];
        const presences = [];
        const presenceSkips = new Map<string, number>();
        for (const row of services) {
            const mapped = mapService(row, {volunteerOf, permanenceAt: (s: Date, e: Date) => bestOverlap(events, s, e)});
            if ("skip" in mapped) { count(presenceSkips, mapped.skip); continue; }
            if (donePresences.has(mapped.presence.id)) { count(presenceSkips, "déjà importée"); continue; }
            presences.push(mapped.presence);
        }

        const skips = (m: Map<string, number>) => m.size ? ` (laissées : ${[...m].map(([k, n]) => `${k} ${n}`).join(", ")})` : "";
        console.log(`À importer : ${tickets.length} écoutes${skips(ticketSkips)}, ${vigilances.length} vigilances${skips(vigilanceSkips)}, ` +
            `${presences.length} présences${skips(presenceSkips)}`);
        if (unknownVolunteers.size) {
            console.log(`${unknownVolunteers.size} bénévole(s) de l'ancien bot sans compte Discord lié dans Solar : leurs écoutes seront importées sans bénévole. ` +
                `Identifiants Discord : ${[...unknownVolunteers].join(", ")}`);
        }
        if (!apply) {
            console.log("Rien n'a été écrit. Relancer avec --apply pour importer.");
            return;
        }

        const status = await prisma.ticketStatus.findUnique({where: {name: "commented"}});
        if (!status) throw new Error("Le statut « commented » manque dans ticket_status");
        for (let i = 0; i < tickets.length; i += 200) {
            await prisma.ticket.createMany({data: tickets.slice(i, i + 200).map(t => ({...t, statusLabel: status.label}))});
        }
        if (vigilances.length) await prisma.vigilance.createMany({data: vigilances, skipDuplicates: true});
        if (presences.length) await prisma.permanencePresence.createMany({data: presences, skipDuplicates: true});
        console.log(`Importé : ${tickets.length} écoutes, ${vigilances.length} vigilances, ${presences.length} présences.`);
    } finally {
        db.close();
        await prisma.$disconnect();
    }
}

main().catch(e => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
});
