import crypto from 'node:crypto';
import fs from 'node:fs';
import http2 from 'node:http2';
import tls from 'node:tls';
import {prisma} from '../prisma.js';
import {activeManagerIds, canBeManager} from './activeManagers.js';
import {getUserPermissions, hasPermission} from './permissions.js';

/**
 * The permanence's Live Activity on managers' iPhones, kept current by the server through Apple's
 * push service (APNs), so it stays right with the app closed: écoutes waiting, who is free, and it
 * ends when the manager leaves the permanence or the permanence ends. The app sends the activity's
 * push token (POST /v1/permanence/live-activity); a periodic check, and every realtime event,
 * push what changed.
 *
 * Needs an APNs key (.p8, "Apple Push Notifications service" in the Apple developer account):
 * APNS_KEY_PATH, APNS_KEY_ID, APNS_TEAM_ID; APNS_BUNDLE_ID (default org.letrefle.solar);
 * APNS_SANDBOX=true for builds installed from Xcode (TestFlight and the App Store use production).
 * Without it, nothing is pushed: the app keeps its activity current itself while it runs.
 */

/** Must match the app's createLiveActivity('PermanenceActivity', …) */
export const ACTIVITY_NAME = 'PermanenceActivity';
const CHECK_MS = 30 * 1000;
/** Unchanged figures are pushed again after this, so the activity never looks out of date. */
const HEARTBEAT_MS = 20 * 60 * 1000;
/** iOS greys the figures if nothing came for this long (the server is down). */
const STALE_MS = 30 * 60 * 1000;
/** Several events in a row (a new écoute, its assignment) make one check. */
const NUDGE_DELAY_MS = 2000;

/** The figures the activity shows: the same props as the app's PermanenceActivity. */
export type ActivityProps = {
    title: string;
    endsAt: string;
    waiting: number;
    available: number;
    inTicket: number;
    updatedAt: string;
};

const timeFormat = new Intl.DateTimeFormat('fr-FR', {hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris'});
export const parisTime = (d: Date) => timeFormat.format(d);

export function activityProps(permanence: {title: string; end: Date}, counts: {waiting: number; available: number; inTicket: number}, now: Date): ActivityProps {
    return {title: permanence.title, endsAt: parisTime(permanence.end), ...counts, updatedAt: parisTime(now)};
}

/** What tells figures apart: the time of reading is not news. */
export const figuresKey = (props: ActivityProps) => JSON.stringify({...props, updatedAt: undefined});

export type ActivityState = {
    token: string;
    userId: string;
    /** Present in the activity's permanence, and still allowed to assign écoutes */
    stillOnDuty: boolean;
    permanenceEnded: boolean;
    lastSent: string | null;
    lastSentAt: Date | null;
};

export type ActivityAction = {token: string; kind: 'end'} | {token: string; kind: 'update'; urgent: boolean} | null;

/**
 * What to push to one activity: end it when its permanence ended or its manager left; push the
 * figures when they changed (urgent when more écoutes wait: the phone shows it at once) or when
 * nothing was pushed for a while.
 */
export function planActivity(state: ActivityState, props: ActivityProps, now: Date): ActivityAction {
    if (state.permanenceEnded || !state.stillOnDuty) return {token: state.token, kind: 'end'};
    const key = figuresKey(props);
    if (state.lastSent === key) {
        const old = !state.lastSentAt || now.getTime() - state.lastSentAt.getTime() >= HEARTBEAT_MS;
        return old ? {token: state.token, kind: 'update', urgent: false} : null;
    }
    let previousWaiting = 0;
    try {
        previousWaiting = state.lastSent ? (JSON.parse(state.lastSent) as ActivityProps).waiting : 0;
    } catch { /* unreadable: treated as none waiting */ }
    return {token: state.token, kind: 'update', urgent: props.waiting > previousWaiting};
}

/** The APNs payload of a Live Activity update or end (content-state as expo-widgets reads it). */
export function apnsPayload(kind: 'update' | 'end', props: ActivityProps, now: Date) {
    const seconds = Math.floor(now.getTime() / 1000);
    return {
        aps: {
            timestamp: seconds,
            event: kind,
            'content-state': {name: ACTIVITY_NAME, props: JSON.stringify(props)},
            ...(kind === 'update' ? {'stale-date': seconds + STALE_MS / 1000} : {'dismissal-date': seconds}),
        },
    };
}

// --- APNs ---

type ApnsConfig = {key: string; keyId: string; teamId: string; topic: string; host: string};

let config: ApnsConfig | null | undefined;
function apnsConfig(): ApnsConfig | null {
    if (config !== undefined) return config;
    const {APNS_KEY_PATH, APNS_KEY_ID, APNS_TEAM_ID} = process.env;
    if (!APNS_KEY_PATH || !APNS_KEY_ID || !APNS_TEAM_ID) {
        config = null;
        return config;
    }
    try {
        config = {
            key: fs.readFileSync(APNS_KEY_PATH, 'utf8'),
            keyId: APNS_KEY_ID,
            teamId: APNS_TEAM_ID,
            topic: `${process.env.APNS_BUNDLE_ID || 'org.letrefle.solar'}.push-type.liveactivity`,
            host: process.env.APNS_SANDBOX === 'true' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com',
        };
    } catch (e) {
        console.warn('[live activity] APNs key unreadable, Live Activities are not pushed:', (e as Error).message);
        config = null;
    }
    return config;
}

export const liveActivityPushEnabled = () => apnsConfig() !== null;

let jwt: {token: string; at: number} | null = null;
/** Apple's provider token, renewed every 50 minutes (it lasts an hour). */
function providerToken(c: ApnsConfig): string {
    if (jwt && Date.now() - jwt.at < 50 * 60 * 1000) return jwt.token;
    const b64 = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url');
    const head = b64({alg: 'ES256', kid: c.keyId});
    const body = b64({iss: c.teamId, iat: Math.floor(Date.now() / 1000)});
    const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), {key: c.key, dsaEncoding: 'ieee-p1363'}).toString('base64url');
    jwt = {token: `${head}.${body}.${sig}`, at: Date.now()};
    return jwt.token;
}

let session: http2.ClientHttp2Session | null = null;
function apnsSession(host: string) {
    if (session && !session.closed && !session.destroyed) return session;
    // Node's own root certificates: with NODE_USE_SYSTEM_CA, a Windows store may not vouch for Apple's chain
    session = http2.connect(host, {ca: [...tls.rootCertificates]});
    session.on('error', e => console.warn('[live activity] APNs connection:', e.message));
    session.on('close', () => { session = null; });
    // Idle between checks: the connection does not keep the process alive
    session.unref();
    return session;
}

/** Sends one push. 'gone': the activity no longer exists (ended on the phone, app removed). */
function sendApns(c: ApnsConfig, token: string, payload: unknown, priority: 5 | 10): Promise<'ok' | 'gone' | 'failed'> {
    return new Promise(resolve => {
        let status = 0;
        let body = '';
        try {
            const req = apnsSession(c.host).request({
                ':method': 'POST',
                ':path': `/3/device/${token}`,
                authorization: `bearer ${providerToken(c)}`,
                'apns-push-type': 'liveactivity',
                'apns-topic': c.topic,
                'apns-priority': String(priority),
                'content-type': 'application/json',
            });
            req.setTimeout(10_000, () => req.close());
            req.on('response', h => { status = Number(h[':status']); });
            req.on('data', d => { body += d; });
            req.on('end', () => {
                if (status === 200) return resolve('ok');
                if (status === 410 || /BadDeviceToken|Unregistered|ExpiredToken/.test(body)) return resolve('gone');
                console.warn(`[live activity] APNs refused: ${status} ${body}`);
                resolve('failed');
            });
            req.on('error', e => {
                console.warn('[live activity] APNs request:', e.message);
                resolve('failed');
            });
            req.end(JSON.stringify(payload));
        } catch (e) {
            console.warn('[live activity] APNs:', (e as Error).message);
            resolve('failed');
        }
    });
}

// --- The check ---

let running = false;

/** Pushes what changed to every registered activity. */
export async function syncLiveActivities(now = new Date()) {
    const c = apnsConfig();
    if (!c || running) return;
    running = true;
    try {
        const rows = await prisma.liveActivityToken.findMany({
            select: {token: true, userId: true, eventId: true, lastSent: true, updatedAt: true, event: {select: {title: true, end: true}}},
        });
        if (!rows.length) return;

        const eventIds = [...new Set(rows.map(r => r.eventId))];
        const [presences, waiting, started] = await Promise.all([
            prisma.permanencePresence.findMany({where: {eventId: {in: eventIds}, leftAt: null}, select: {eventId: true, userId: true}}),
            prisma.ticket.count({where: {statusName: 'waiting'}}),
            prisma.ticket.findMany({where: {statusName: 'started', assignedUserId: {not: null}}, select: {assignedUserId: true}}),
        ]);
        const busy = new Set(started.map(t => t.assignedUserId!));
        const presentBy = new Map<string, string[]>();
        for (const p of presences) presentBy.set(p.eventId, [...(presentBy.get(p.eventId) ?? []), p.userId]);
        // Kept up to date for the active managers of the permanence only (#334)
        const active = await activeManagerIds(now);
        const managers = new Map<string, boolean>();
        for (const id of new Set(rows.map(r => r.userId))) managers.set(id, active.includes(id) && canBeManager(await getUserPermissions(id)));

        for (const row of rows) {
            const present = presentBy.get(row.eventId) ?? [];
            const inTicket = present.filter(id => busy.has(id)).length;
            const ended = row.event.end.getTime() <= now.getTime();
            const props = activityProps(row.event, {waiting, available: present.length - inTicket, inTicket}, now);
            const action = planActivity({
                token: row.token,
                userId: row.userId,
                stillOnDuty: present.includes(row.userId) && !!managers.get(row.userId),
                permanenceEnded: ended,
                lastSent: row.lastSent,
                lastSentAt: row.lastSent ? row.updatedAt : null,
            }, props, now);
            if (!action) continue;

            if (action.kind === 'end') {
                await sendApns(c, row.token, apnsPayload('end', props, now), 10);
                // Ended or not, this activity is done with: the app starts a new one if needed
                await prisma.liveActivityToken.deleteMany({where: {token: row.token}});
                continue;
            }
            const result = await sendApns(c, row.token, apnsPayload('update', props, now), action.urgent ? 10 : 5);
            if (result === 'gone') await prisma.liveActivityToken.deleteMany({where: {token: row.token}});
            else if (result === 'ok') await prisma.liveActivityToken.update({where: {token: row.token}, data: {lastSent: figuresKey(props)}});
        }
    } catch (e) {
        console.warn('[live activity] check failed:', e);
    } finally {
        running = false;
    }
}

let nudgeTimer: NodeJS.Timeout | null = null;
/** Something happened (a new écoute, an assignment, someone joined): check soon. */
export function nudgeLiveActivities() {
    if (!liveActivityPushEnabled() || nudgeTimer) return;
    nudgeTimer = setTimeout(() => {
        nudgeTimer = null;
        void syncLiveActivities();
    }, NUDGE_DELAY_MS);
}

export function startLiveActivitySync() {
    if (!liveActivityPushEnabled()) {
        console.log('[live activity] No APNs key (APNS_KEY_PATH, APNS_KEY_ID, APNS_TEAM_ID): Live Activities are only updated by the app');
        return null;
    }
    void syncLiveActivities();
    return setInterval(() => void syncLiveActivities(), CHECK_MS);
}
