import "dotenv/config";
import {PrismaClient} from "../../generated/prisma";
import {PrismaMariaDb} from "@prisma/adapter-mariadb";
import {generateRandomString, hashPassword} from "better-auth/crypto";
import {DEFAULT_ROLES} from "../../apps/api/src/lib/defaultRoles";
import {ensureBaseData, PUBLIC_CHANNEL, VOLUNTEERS_CHANNEL} from "../../apps/api/src/lib/baseData";
import {VOLUNTEER_PRIVACY_VERSION} from "../../apps/web/lib/volunteer-privacy";
import {assertDemoDatabase, DEMO_DOMAIN, isDemoEmail} from "./demo-guard.mjs";

/**
 * Empties the review demo's database (every table but Prisma's migrations), then fills it
 * (scripts/deploy/demo.sh reset, after `prisma migrate deploy` on that database only) with a small association that looks alive: fictitious volunteers, a
 * permanence in progress whatever the hour, écoutes waiting and in progress, the shared chats, the
 * planning of the coming weeks and a history. Every person and every message is made up.
 *
 * The reviewers' account: DEMO_REVIEW_EMAIL (default review@demo.letrefle.org) and
 * DEMO_REVIEW_PASSWORD (required), an ordinary volunteer.
 *
 * Refuses to run unless SOLAR_DEMO=1 and the database's name contains "demo" (demo-guard.ts).
 */

const databaseUrl = process.env.DATABASE_URL ?? "";
assertDemoDatabase(databaseUrl, process.env);
const prisma = new PrismaClient({adapter: new PrismaMariaDb(databaseUrl)});

const REVIEW_EMAIL = (process.env.DEMO_REVIEW_EMAIL || `review@${DEMO_DOMAIN}`).trim().toLowerCase();
const REVIEW_PASSWORD = process.env.DEMO_REVIEW_PASSWORD ?? "";
const VOLUNTEER = "Bénévole Écoutant";
const REFERENT = "Référent Bénévole Écoutant";
const BOARD = "Conseil d'Administration";
const OWNER_SETTING_KEY = "owner_user_id";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

interface Person {
    key: string;
    name: string;
    pseudo: string;
    role: string;
}

const PEOPLE: Person[] = [
    {key: "camille", name: "Camille Martin", pseudo: "Camille", role: BOARD},
    {key: "yanis", name: "Yanis Bernard", pseudo: "Yanis", role: REFERENT},
    {key: "lea", name: "Léa Dubois", pseudo: "Léa", role: VOLUNTEER},
    {key: "hugo", name: "Hugo Petit", pseudo: "Hugo", role: VOLUNTEER},
    {key: "ines", name: "Inès Moreau", pseudo: "Inès", role: VOLUNTEER},
    {key: "theo", name: "Théo Laurent", pseudo: "Théo", role: VOLUNTEER},
    {key: "sarah", name: "Sarah Garnier", pseudo: "Sarah", role: VOLUNTEER},
    {key: "nathan", name: "Nathan Roux", pseudo: "Nathan", role: "Bénévole en formation"},
];

/** Écoutes: what the person wrote (null author) and the volunteer's answers, gentle and made up */
const CONVERSATIONS: Array<{visitor: string; lines: Array<[who: "visitor" | "volunteer", text: string]>}> = [
    {
        visitor: "Alex",
        lines: [
            ["visitor", "Bonsoir, je ne sais pas trop si c'est le bon endroit…"],
            ["volunteer", "Bonsoir, vous êtes au bon endroit. Je suis là pour vous écouter, prenez votre temps."],
            ["visitor", "C'est la période des partiels et je n'arrive plus à dormir, j'ai l'impression de ne jamais en faire assez."],
            ["volunteer", "Ça a l'air vraiment épuisant. Depuis combien de temps vous vous sentez comme ça ?"],
        ],
    },
    {
        visitor: "Sam",
        lines: [
            ["visitor", "Salut. Je viens de déménager pour mes études et je ne connais personne ici."],
            ["volunteer", "Salut Sam, merci d'avoir écrit. Ça peut être difficile, un nouveau départ loin de ses repères."],
            ["visitor", "Oui, les soirées sont longues. Parler un peu ça fait du bien."],
        ],
    },
];

const WAITING_OPENERS = [
    "Bonsoir, est-ce que quelqu'un est disponible pour parler ?",
    "Bonjour, j'aurais besoin de vider mon sac un moment.",
];

const SHARED_MESSAGES: Array<[channel: string, who: string, text: string, hoursAgo: number]> = [
    [PUBLIC_CHANNEL.id, "camille", "Bienvenue aux nouveaux bénévoles de ce mois-ci ! N'hésitez pas à vous présenter ici.", 30],
    [PUBLIC_CHANNEL.id, "nathan", "Bonjour à tous, je suis Nathan, en formation depuis la semaine dernière. Ravi de vous rejoindre !", 29],
    [PUBLIC_CHANNEL.id, "lea", "Bienvenue Nathan ! Si tu veux, je peux t'accompagner sur ta première permanence.", 28],
    [PUBLIC_CHANNEL.id, "yanis", "Rappel : la réunion d'équipe a lieu jeudi à 19 h, sur Solar en vocal.", 5],
    [VOLUNTEERS_CHANNEL.id, "hugo", "Quelqu'un peut me remplacer samedi soir ? J'ai un empêchement.", 20],
    [VOLUNTEERS_CHANNEL.id, "ines", "Je peux prendre ta place Hugo, je m'inscris sur le planning.", 19],
    [VOLUNTEERS_CHANNEL.id, "hugo", "Merci beaucoup Inès !", 19],
    [VOLUNTEERS_CHANNEL.id, "sarah", "Petit conseil du jour : pensez à faire une pause entre deux écoutes, même courte.", 3],
];

const PERMANENCE_CHAT: Array<[who: string, text: string, minutesAgo: number]> = [
    ["yanis", "Bonsoir l'équipe, je suis référent ce soir. Je reste disponible pour un débrief après vos écoutes.", 55],
    ["lea", "Bonsoir ! Je prends l'écoute d'Alex.", 40],
    ["theo", "Je suis là aussi, prêt à recevoir.", 25],
];

const at = (ms: number) => new Date(ms);
const id = () => generateRandomString(32);

async function main() {
    if (!isDemoEmail(REVIEW_EMAIL)) throw new Error(`DEMO_REVIEW_EMAIL must end with @${DEMO_DOMAIN}`);
    if (REVIEW_PASSWORD.length < 12) throw new Error("DEMO_REVIEW_PASSWORD (12 characters at least) is required");
    const now = Date.now();
    await wipe();

    // What every Solar database has: statuses, shared channels, roles
    await ensureBaseData(prisma);
    for (const role of DEFAULT_ROLES) {
        await prisma.role.upsert({
            where: {name: role.name},
            update: {},
            create: {name: role.name, weight: role.weight, icon: role.icon, permissions: JSON.stringify(role.permissions)},
        });
    }

    // The volunteers (none can sign in: no password), then the reviewers' account
    const users = new Map<string, string>();
    for (const p of PEOPLE) {
        const userId = id();
        users.set(p.key, userId);
        await prisma.user.create({
            data: {
                id: userId, name: p.name, email: `${p.key}@${DEMO_DOMAIN}`, emailVerified: true,
                username: p.key, displayUsername: p.pseudo, role: p.role, documentsStatus: "validated",
                onboardedAt: at(now - 60 * DAY), createdAt: at(now - 90 * DAY), updatedAt: at(now),
            },
        });
    }
    await prisma.settings.upsert({
        where: {key: OWNER_SETTING_KEY},
        update: {value: users.get("camille")!},
        create: {key: OWNER_SETTING_KEY, value: users.get("camille")!},
    });

    const reviewerId = id();
    users.set("review", reviewerId);
    await prisma.user.create({
        data: {
            id: reviewerId, name: "Compte de démonstration (App Review)", email: REVIEW_EMAIL, emailVerified: true,
            username: "app_review", displayUsername: "App Review", role: VOLUNTEER, documentsStatus: "validated",
            onboardedAt: at(now), createdAt: at(now - 7 * DAY), updatedAt: at(now),
        },
    });
    await prisma.account.create({
        data: {
            id: id(), userId: reviewerId, accountId: reviewerId, providerId: "credential",
            password: await hashPassword(REVIEW_PASSWORD), createdAt: at(now), updatedAt: at(now),
        },
    });
    await prisma.documentAcceptance.create({
        data: {userId: reviewerId, privacyVersion: VOLUNTEER_PRIVACY_VERSION, signatureName: "App Review", acceptedAt: at(now)},
    });

    // The permanence in progress: whatever the hour the reviewers come, for the whole review
    const current = await permanence("Permanence de démonstration", now - HOUR, now + 7 * DAY, [
        ["yanis", REFERENT], ["lea", VOLUNTEER], ["theo", VOLUNTEER], ["ines", VOLUNTEER], ["review", VOLUNTEER],
    ], users);
    for (const key of ["yanis", "lea", "theo"]) {
        await prisma.permanencePresence.create({data: {eventId: current.eventId, userId: users.get(key)!, joinedAt: at(now - 50 * 60_000)}});
    }
    await prisma.permanenceManager.create({data: {eventId: current.eventId, userId: users.get("yanis")!, since: at(now - HOUR)}});
    for (const [who, text, minutes] of PERMANENCE_CHAT) {
        await message(current.channelId, users.get(who)!, text, now - minutes * 60_000);
    }

    // The coming evenings (20 h – 23 h, Paris), half-filled so that the reviewers can sign up
    const keys = ["lea", "hugo", "ines", "theo", "sarah", "nathan"];
    for (let d = 1; d <= 21; d++) {
        const day = new Date(now + d * DAY);
        const start = parisTime(day, 20);
        const team: Array<[string, string]> = [["yanis", REFERENT], [keys[d % keys.length], VOLUNTEER], [keys[(d + 2) % keys.length], VOLUNTEER]];
        // The reviewers' account already signed up for two evenings (Accueil › Mes prochaines permanences)
        if (d === 2 || d === 5) team.push(["review", VOLUNTEER]);
        await permanence("Permanence du soir", start, start + 3 * HOUR, team, users);
    }
    // And the past weeks, for the history and the statistics
    const past: number[] = [];
    for (let d = 1; d <= 28; d++) {
        const start = parisTime(new Date(now - d * DAY), 20);
        const team: Array<[string, string]> = [["yanis", REFERENT], [keys[d % keys.length], VOLUNTEER], [keys[(d + 3) % keys.length], VOLUNTEER]];
        await permanence("Permanence du soir", start, start + 3 * HOUR, team, users);
        past.push(start);
    }

    // Écoutes: two waiting, two in progress, and finished ones with their transmission
    for (const [i, opener] of WAITING_OPENERS.entries()) {
        const t = await ticket("waiting", "Non-Assignée", null, now - (6 + i * 4) * 60_000, {visitorName: i === 0 ? "Visiteur" : "Jo"});
        await message(t.channelId, null, opener, now - (6 + i * 4) * 60_000, t.ticketId);
    }
    for (const [i, c] of CONVERSATIONS.entries()) {
        const volunteer = users.get(i === 0 ? "lea" : "theo")!;
        const started = now - (35 - i * 10) * 60_000;
        const t = await ticket("started", "En cours", volunteer, started, {visitorName: c.visitor});
        for (const [j, [who, text]] of c.lines.entries()) {
            await message(t.channelId, who === "visitor" ? null : volunteer, text, started + j * 3 * 60_000, t.ticketId);
        }
    }
    for (const [i, start] of past.slice(0, 12).entries()) {
        const volunteer = users.get(keys[i % keys.length])!;
        const t = await ticket("commented", "Terminée", volunteer, start + 40 * 60_000, {visitorName: "Visiteur"}, {
            info: "Personne étudiante, stress lié aux examens et au sommeil.",
            observations: "Échange apaisé ; la personne a pu nommer ce qui la pèse et envisage d'en parler à un proche.",
            problematic: "Stress et isolement",
        });
        await message(t.channelId, null, "Bonsoir, merci d'être là.", start + 40 * 60_000, t.ticketId);
        await message(t.channelId, volunteer, "Bonsoir, je vous écoute.", start + 41 * 60_000, t.ticketId);
    }

    for (const [channel, who, text, hours] of SHARED_MESSAGES) {
        await message(channel, users.get(who)!, text, now - hours * HOUR);
    }

    console.log(`Demo ready: ${PEOPLE.length} volunteers, the permanence in progress, ${WAITING_OPENERS.length + CONVERSATIONS.length + 12} écoutes.`);
    console.log(`Reviewers' account: ${REVIEW_EMAIL}`);
}

/** Every table of the demo's database emptied, its schema and migrations kept */
async function wipe() {
    const tables = await prisma.$queryRawUnsafe<Array<{name: string}>>(
        "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' AND TABLE_NAME <> '_prisma_migrations'",
    );
    await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET FOREIGN_KEY_CHECKS = 0");
        for (const {name} of tables) {
            if (!/^[A-Za-z0-9_]+$/.test(name)) continue;
            await tx.$executeRawUnsafe(`DELETE FROM \`${name}\``);
        }
        await tx.$executeRawUnsafe("SET FOREIGN_KEY_CHECKS = 1");
    }, {timeout: 120_000});
}

/** 20 h in Paris on that day, as a timestamp (summer or winter time) */
function parisTime(day: Date, hour: number): number {
    const ymd = day.toLocaleDateString("sv-SE", {timeZone: "Europe/Paris"});
    const guess = Date.parse(`${ymd}T${String(hour).padStart(2, "0")}:00:00Z`);
    const shown = Number(new Date(guess).toLocaleString("en-GB", {timeZone: "Europe/Paris", hour: "2-digit", hour12: false}));
    return guess - (shown - hour) * HOUR;
}

async function permanence(title: string, start: number, end: number, team: Array<[string, string]>, users: Map<string, string>) {
    const channel = await prisma.channel.create({data: {name: title}});
    const event = await prisma.event.create({
        data: {title, start: at(start), end: at(end), userId: users.get("camille")!, channelID: channel.id},
    });
    const slots = new Map<string, string>();
    for (const [role, goal] of [[REFERENT, 1], [VOLUNTEER, 4]] as const) {
        const slot = await prisma.roleSlot.create({data: {eventId: event.id, role, goalCount: goal}});
        slots.set(role, slot.id);
    }
    for (const [key, role] of team) {
        await prisma.eventRegistration.create({
            data: {userId: users.get(key)!, roleSlotId: slots.get(role)!, eventId: event.id, registeredAt: at(start - 5 * DAY)},
        });
    }
    return {eventId: event.id, channelId: channel.id};
}

async function ticket(
    statusName: string, statusLabel: string, assignedUserId: string | null, createdAt: number,
    metadata: Record<string, string>, transmission: {info?: string; observations?: string; problematic?: string} = {},
) {
    const t = await prisma.ticket.create({
        data: {
            discordUserID: `web:demo-${generateRandomString(12)}`, source: "web", metadata,
            createdAt: at(createdAt), updatedAt: at(createdAt), statusName, statusLabel, assignedUserId, ...transmission,
        },
    });
    const name = `Ticket-${String(t.id).padStart(5, "0")}`;
    const channel = await prisma.channel.create({data: {name}});
    await prisma.ticket.update({where: {id: t.id}, data: {channelId: channel.id, channelName: name}});
    return {ticketId: t.id, channelId: channel.id};
}

function message(channelId: string, userId: string | null, text: string, when: number, ticketId?: number) {
    return prisma.message.create({
        data: {channelId, userId, content: Buffer.from(text, "utf8"), createdAt: at(when), ticketId: ticketId ?? null},
    });
}

main()
    .catch(e => {
        console.error(e instanceof Error ? e.message : e);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
