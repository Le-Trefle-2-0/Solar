import {createHmac, timingSafeEqual} from 'crypto';
import {prisma} from '../prisma.js';
import {open, seal} from './secretBox.js';

/**
 * The Discord Activity: Solar's écoute page shown inside Discord (Embedded App SDK). The person's
 * messages go to Solar only, never into a Discord conversation.
 *
 * Inside Discord the page lives on https://<application id>.discordsays.com, in an iframe of
 * discord.com: cookies would be third-party there, so the page proves who it is with a signed
 * session sent in a header. The session holds the Discord id that Discord itself gave us (OAuth
 * code exchanged here, user read from Discord's API with that token), never one the page claims.
 */

const SESSION_TTL_MS = 12 * 60 * 60_000;
export const SESSION_HEADER = 'x-activity-session';

function secret(): string {
    const value = process.env.WS_GUEST_SECRET;
    if (!value) throw new Error('WS_GUEST_SECRET is not set');
    // Its own key: an Activity session is not a widget visitor's credentials
    return createHmac('sha256', value).update('discord-activity-session').digest('hex');
}

const sign = (discordUserId: string, exp: number) =>
    createHmac('sha256', secret()).update(`${discordUserId}.${exp}`).digest('base64url');

export function issueActivitySession(discordUserId: string, now = Date.now()): string {
    const exp = now + SESSION_TTL_MS;
    return `${discordUserId}.${exp}.${sign(discordUserId, exp)}`;
}

/** The Discord id of a valid, unexpired session; null otherwise. */
export function verifyActivitySession(value: unknown, now = Date.now()): string | null {
    if (typeof value !== 'string' || value.length > 200) return null;
    const [discordUserId, expText, sig] = value.split('.');
    if (!discordUserId || !/^\d{15,22}$/.test(discordUserId) || !sig) return null;
    const exp = Number(expText);
    if (!Number.isFinite(exp) || exp <= now) return null;
    let expected: string;
    try {
        expected = sign(discordUserId, exp);
    } catch {
        return null;
    }
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b) ? discordUserId : null;
}

/** Realtime: the person reads their écoute's room as a guest; the `dact_` prefix tells the service it is the Activity. */
export const activityGuestUid = (ticketId: number) => `dact_${ticketId}`;

// ---- The application's OAuth secret, needed to exchange the code Discord gives the page ----

const SECRET_KEY = 'discord_activity_client_secret';
const SECRET_PURPOSE = 'discord-activity-client-secret';

/**
 * The secret saved in the bot settings; otherwise the one of « Se connecter avec Discord » (.env), when the bot
 * is that same application: a secret is only valid for its own application.
 */
export async function readClientSecret(applicationId: string | null | undefined): Promise<string | null> {
    const row = await prisma.settings.findUnique({where: {key: SECRET_KEY}}).catch(() => null);
    const stored = row ? open(row.value, SECRET_PURPOSE) : null;
    return stored ?? envSecretFor(applicationId);
}

export function envSecretFor(applicationId: string | null | undefined, env: Record<string, string | undefined> = process.env) {
    const sameApplication = !!applicationId && env.DISCORD_CLIENT_ID?.trim() === applicationId;
    return sameApplication ? env.DISCORD_CLIENT_SECRET?.trim() || null : null;
}

export async function saveClientSecret(value: string) {
    const sealed = seal(value, SECRET_PURPOSE);
    await prisma.settings.upsert({where: {key: SECRET_KEY}, update: {value: sealed}, create: {key: SECRET_KEY, value: sealed}});
}

export const looksLikeClientSecret = (value: string) => /^[\w-]{20,64}$/.test(value);

export class ActivityAuthError extends Error {
    constructor(readonly code: 'not_configured' | 'invalid_code' | 'unavailable') {
        super(code);
    }
}

/**
 * Exchanges the page's OAuth code: the access token the page hands back to the SDK, and the
 * Discord id read from Discord's API. Nothing of it is stored.
 */
export async function exchangeActivityCode(
    code: string,
    {applicationId, clientSecret, fetchImpl = fetch}: {applicationId: string; clientSecret: string; fetchImpl?: typeof fetch},
): Promise<{accessToken: string; discordUserId: string}> {
    let res: Response;
    try {
        res = await fetchImpl('https://discord.com/api/v10/oauth2/token', {
            method: 'POST',
            headers: {'content-type': 'application/x-www-form-urlencoded'},
            body: new URLSearchParams({client_id: applicationId, client_secret: clientSecret, grant_type: 'authorization_code', code}),
            signal: AbortSignal.timeout(10_000),
        });
    } catch {
        throw new ActivityAuthError('unavailable');
    }
    if (res.status === 400 || res.status === 401) throw new ActivityAuthError('invalid_code');
    if (!res.ok) throw new ActivityAuthError('unavailable');
    const token = await res.json() as {access_token?: string};
    if (!token.access_token) throw new ActivityAuthError('invalid_code');

    let me: Response;
    try {
        me = await fetchImpl('https://discord.com/api/v10/users/@me', {
            headers: {Authorization: `Bearer ${token.access_token}`},
            signal: AbortSignal.timeout(10_000),
        });
    } catch {
        throw new ActivityAuthError('unavailable');
    }
    if (!me.ok) throw new ActivityAuthError('invalid_code');
    const user = await me.json() as {id?: string};
    if (!user.id || !/^\d{15,22}$/.test(user.id)) throw new ActivityAuthError('invalid_code');
    return {accessToken: token.access_token, discordUserId: user.id};
}
