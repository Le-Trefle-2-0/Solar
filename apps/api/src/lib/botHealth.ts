import {Resend} from 'resend';
import {prisma} from '../prisma.js';
import {getOwnerId, hasPermission, resolveActor} from './permissions.js';
import {splitRoles} from './roleAssignment.js';
import {STANDING_SELECT} from './accountStanding.js';
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]!));

/**
 * The Discord bot's health (#305). The bot says every minute whether it is connected to Discord
 * (POST /v1/bot/health), and at once when that changes. Silent for 3 minutes, or away from
 * Discord as long: those who manage Solar's settings get an e-mail; another when it is back.
 *
 * Kept in the settings table, so an API restart neither forgets an outage nor raises a false
 * one. A Solar whose bot never reported (not set up, a developer's computer) never alerts.
 */

export const BOT_HEALTH_KEY = 'bot_health';
/** Down for this long before anyone is told: a reconnection usually takes seconds */
export const ALERT_AFTER_MS = 3 * 60_000;

export type DiscordState = 'ready' | 'reconnecting';

export interface BotHealth {
    /** Last report of the bot */
    lastSeen: number;
    discord: DiscordState;
    /** Since when Discord is in that state */
    since: number;
    /** Round trip to Discord, in milliseconds */
    ping: number | null;
    /** The outage the admins were told about (cleared once told it is over) */
    alertedAt: number | null;
}

export type Verdict = 'ok' | 'silent' | 'discord_lost';

/** What is wrong, if anything, and for long enough to tell */
export function verdict(health: BotHealth | null, now: number): Verdict {
    if (!health) return 'ok';
    if (now - health.lastSeen > ALERT_AFTER_MS) return 'silent';
    if (health.discord !== 'ready' && now - health.since > ALERT_AFTER_MS) return 'discord_lost';
    return 'ok';
}

export async function readBotHealth(): Promise<BotHealth | null> {
    const row = await prisma.settings.findUnique({where: {key: BOT_HEALTH_KEY}});
    if (!row) return null;
    try {
        const h = JSON.parse(row.value) as Partial<BotHealth>;
        if (typeof h.lastSeen !== 'number' || typeof h.since !== 'number') return null;
        return {lastSeen: h.lastSeen, discord: h.discord === 'ready' ? 'ready' : 'reconnecting', since: h.since, ping: typeof h.ping === 'number' ? h.ping : null, alertedAt: typeof h.alertedAt === 'number' ? h.alertedAt : null};
    } catch {
        return null;
    }
}

async function writeBotHealth(health: BotHealth) {
    const value = JSON.stringify(health);
    await prisma.settings.upsert({where: {key: BOT_HEALTH_KEY}, update: {value}, create: {key: BOT_HEALTH_KEY, value}});
}

/** A report of the bot: the state, and since when if it changed */
export function nextHealth(previous: BotHealth | null, report: {discord: DiscordState; ping: number | null}, now: number): BotHealth {
    const changed = !previous || previous.discord !== report.discord || now - previous.lastSeen > ALERT_AFTER_MS;
    return {
        lastSeen: now,
        discord: report.discord,
        since: changed ? now : previous.since,
        ping: report.ping,
        alertedAt: previous?.alertedAt ?? null,
    };
}

export async function recordBotReport(report: {discord: DiscordState; ping: number | null}, now = Date.now()) {
    const health = nextHealth(await readBotHealth(), report, now);
    await writeBotHealth(health);
    // Back: said at once, not at the next check
    if (health.alertedAt && verdict(health, now) === 'ok') await checkBotHealth(now);
    return health;
}

/** Those who manage the settings (the Discord set-up is there), and the owner */
async function alertRecipients(): Promise<string[]> {
    const [roles, ownerId] = await Promise.all([prisma.role.findMany({select: {name: true, permissions: true}}), getOwnerId()]);
    const managing = roles.filter(r => {
        try {
            return hasPermission(JSON.parse(r.permissions || '[]'), 'settings.manage');
        } catch {
            return false;
        }
    });
    const users = await prisma.user.findMany({
        where: {OR: [...(ownerId ? [{id: ownerId}] : []), ...managing.map(r => ({role: {contains: r.name}}))]},
        select: {id: true, email: true, role: true, ...STANDING_SELECT},
    });
    return users
        .filter(u => u.email && (u.id === ownerId || splitRoles(u.role).some(name => managing.some(r => r.name === name))))
        .filter(u => {
            const actor = resolveActor(u, ownerId, roles.filter(r => splitRoles(u.role).includes(r.name)));
            return !!actor && hasPermission(actor.permissions, 'settings.manage');
        })
        .map(u => u.email);
}

const SITE = () => (process.env.BETTER_AUTH_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://solar.letrefle.org').replace(/\/$/, '');

export function alertEmail(kind: 'silent' | 'discord_lost' | 'back', health: BotHealth, now: number): {subject: string; html: string} {
    const since = new Date(kind === 'silent' ? health.lastSeen : health.since).toLocaleString('fr-FR', {timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short'});
    const minutes = Math.round((now - (health.alertedAt ?? now)) / 60_000);
    const [subject, body] = kind === 'back'
        ? ['Le bot Discord fonctionne à nouveau', `<p>Le bot Discord est de nouveau connecté${minutes ? ` (interruption d'environ ${minutes} minute${minutes > 1 ? 's' : ''})` : ''}. Les écoutes Discord reprennent normalement.</p>`]
        : kind === 'silent'
            ? ['Le bot Discord ne répond plus', `<p>Le bot Discord ne donne plus de nouvelles à Solar depuis le ${escapeHtml(since)}. Tant qu'il est arrêté, les personnes ne peuvent pas ouvrir d'écoute sur Discord et les messages des écoutes en cours ne sont pas transmis.</p><p>Sur le serveur : <code>pm2 status solar-bot</code>, puis <code>pm2 logs solar-bot</code>. pm2 le relance de lui-même après un arrêt, mais abandonne après 15 échecs rapprochés (<code>pm2 restart solar-bot</code>).</p>`]
            : ['Le bot Discord est déconnecté de Discord', `<p>Le bot Discord tourne, mais n'est plus connecté à Discord depuis le ${escapeHtml(since)} : il essaie de s'y reconnecter. Tant que cela dure, les écoutes Discord ne passent pas.</p><p>Voir <a href="https://discordstatus.com">l'état de Discord</a>, et sur le serveur <code>pm2 logs solar-bot</code>. Un jeton révoqué se remplace dans Configuration › Discord.</p>`];
    return {
        subject: `[Solar] ${subject}`,
        html: `${body}<p><a href="${SITE()}/app/admin/settings/discord">Configuration › Discord</a></p><p style="color:#888;font-size:12px">Envoyé à ceux qui gèrent la configuration de Solar.</p>`,
    };
}

let resend: Resend | null = null;

async function sendAlert(kind: 'silent' | 'discord_lost' | 'back', health: BotHealth, now: number, send = defaultSend) {
    const recipients = await alertRecipients();
    const {subject, html} = alertEmail(kind, health, now);
    console.warn(`[bot-health] ${subject} (${recipients.length} recipient${recipients.length > 1 ? 's' : ''})`);
    for (const to of recipients) await send(to, subject, html);
}

async function defaultSend(to: string, subject: string, html: string) {
    if (!process.env.RESEND_API_KEY) return;
    resend ??= new Resend(process.env.RESEND_API_KEY);
    const {error} = await resend.emails.send({from: 'Solar <noreply@solar.letrefle.org>', to, subject, html});
    if (error) console.warn('[bot-health] e-mail not sent:', error.message);
}

/** Once a minute: an outage long enough is told once, and its end once */
export async function checkBotHealth(now = Date.now()) {
    const health = await readBotHealth();
    if (!health) return;
    const v = verdict(health, now);
    if (v !== 'ok' && !health.alertedAt) {
        await writeBotHealth({...health, alertedAt: now});
        await sendAlert(v, health, now);
    } else if (v === 'ok' && health.alertedAt) {
        await writeBotHealth({...health, alertedAt: null});
        await sendAlert('back', health, now);
    }
}

export function startBotHealthCheck() {
    const run = () => void checkBotHealth().catch(e => console.warn('[bot-health] check failed:', (e as Error).message));
    setInterval(run, 60_000).unref();
}
