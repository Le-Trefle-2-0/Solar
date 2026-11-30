import {prisma} from '../prisma.js';
import {DEFAULT_PREFERENCES, type NotificationPreferences} from '../routes/v1/notifications.js';
import {getUserPermissions, hasPermission} from './permissions.js';
import {unreadEcoutes} from './unread.js';

/**
 * Push notifications to the mobile app, through Expo's push service (which relays them to
 * Apple and Google). The same notices as the desktop app, with the same preferences: a message in
 * one of my écoutes, an écoute assigned to me, a new écoute waiting while I am on a permanence
 * (those who may assign écoutes), a permanence I am registered for about to start.
 *
 * A notice never carries an écoute's content (it shows on the lock screen), only which écoute and
 * what happened. The app hides notices that arrive while it is open.
 */

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Expo takes at most 100 notices per request. */
const BATCH = 100;
/** A busy écoute pushes one notice per minute at most, as on the desktop. */
export const THROTTLE_MS = 60 * 1000;
/** How far after its start a permanence is still announced (the API was restarting). */
const LATE_MS = 5 * 60 * 1000;
/** The longest reminder lead the settings offer, in minutes. */
const MAX_LEAD_MINUTES = 60;
const REMINDER_CHECK_MS = 60 * 1000;

export interface PushNotice {
    title: string;
    body: string;
    /** What the app opens when the notice is tapped */
    data: {kind: 'ticket'; channelId: string} | {kind: 'permanence'; eventId: string} | {kind: 'spectate'};
    /** Groups notices on the phone (one thread per écoute) and throttles them */
    key: string;
}

export interface ExpoMessage {
    to: string;
    title: string;
    body: string;
    data: PushNotice['data'];
    sound: 'default';
    threadId: string;
    priority: 'high';
    /** The app icon's count: my écoutes with unread messages */
    badge?: number;
}

/** Keeps a notice from repeating within THROTTLE_MS, per volunteer. */
export class PushThrottle {
    private last = new Map<string, number>();

    allow(key: string, now: number): boolean {
        const previous = this.last.get(key);
        if (previous !== undefined && now - previous < THROTTLE_MS) return false;
        this.last.set(key, now);
        // Old entries are useless: keep the map small
        if (this.last.size > 5000) {
            for (const [k, t] of this.last) if (now - t >= THROTTLE_MS) this.last.delete(k);
        }
        return true;
    }
}

const throttle = new PushThrottle();

export const reference = (id: number) => String(id).padStart(5, '0');

export function ticketMessageNotice(ticketId: number, channelId: string): PushNotice {
    return {
        title: 'Nouveau message',
        body: `Nouveau message dans l'écoute n°${reference(ticketId)}.`,
        data: {kind: 'ticket', channelId},
        key: `message:${channelId}`,
    };
}

export function ticketAssignedNotice(ticketId: number, channelId: string): PushNotice {
    return {
        title: 'Nouvelle écoute attribuée',
        body: `L'écoute n°${reference(ticketId)} vous a été attribuée.`,
        data: {kind: 'ticket', channelId},
        key: `assigned:${channelId}`,
    };
}

export function ticketOpenedNotice(ticketId: number | undefined, channelId: string): PushNotice {
    return {
        title: 'Nouvelle écoute en attente',
        body: `${typeof ticketId === 'number' ? `L'écoute n°${reference(ticketId)}` : 'Une écoute'} attend d'être attribuée.`,
        data: {kind: 'ticket', channelId},
        key: `opened:${channelId}`,
    };
}

const timeFormat = new Intl.DateTimeFormat('fr-FR', {hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris'});

export function permanenceNotice(event: {id: string; title: string; start: Date}, now: number): PushNotice {
    const minutes = Math.round((event.start.getTime() - now) / 60000);
    const when = minutes > 0 ? `commence dans ${minutes} min (${timeFormat.format(event.start)})` : 'commence maintenant';
    return {
        title: 'Permanence',
        body: `La permanence « ${event.title} » ${when}.`,
        data: {kind: 'permanence', eventId: event.id},
        key: `permanence:${event.id}`,
    };
}

/** Whether a volunteer's reminder for this permanence is due now. */
export function reminderDue(start: Date, leadMinutes: number, now: number): boolean {
    const t = start.getTime();
    return now >= t - leadMinutes * 60_000 && now <= t + LATE_MS;
}

/** The messages to send for one notice: one per phone. */
export function expoMessages(tokens: string[], notice: PushNotice, badge?: number): ExpoMessage[] {
    return tokens.map(to => ({
        to,
        title: notice.title,
        body: notice.body,
        data: notice.data,
        sound: 'default',
        threadId: notice.key,
        priority: 'high',
        ...(badge === undefined ? {} : {badge}),
    }));
}

/** Tokens Expo says are gone (app removed, notifications refused for good). */
export function goneTokens(sent: ExpoMessage[], tickets: Array<{status?: string; details?: {error?: string}}>): string[] {
    return tickets.flatMap((t, i) => (t?.status === 'error' && t.details?.error === 'DeviceNotRegistered' && sent[i] ? [sent[i].to] : []));
}

async function preferencesOf(userIds: string[]): Promise<Map<string, NotificationPreferences>> {
    const rows = await prisma.notificationPreference.findMany({where: {userId: {in: userIds}}});
    const byUser = new Map<string, NotificationPreferences>();
    for (const id of userIds) byUser.set(id, DEFAULT_PREFERENCES);
    for (const row of rows) byUser.set(row.userId, {...DEFAULT_PREFERENCES, ...row});
    return byUser;
}

async function tokensOf(userIds: string[]): Promise<Map<string, string[]>> {
    const devices = await prisma.pushDevice.findMany({where: {userId: {in: userIds}}, select: {userId: true, token: true}});
    const byUser = new Map<string, string[]>();
    for (const d of devices) byUser.set(d.userId, [...(byUser.get(d.userId) ?? []), d.token]);
    return byUser;
}

async function send(messages: ExpoMessage[]) {
    for (let i = 0; i < messages.length; i += BATCH) {
        const batch = messages.slice(i, i + BATCH);
        try {
            const res = await fetch(EXPO_PUSH_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    // Only when "Enhanced security for push notifications" is on in Expo
                    ...(process.env.EXPO_ACCESS_TOKEN ? {Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}`} : {}),
                },
                body: JSON.stringify(batch),
            });
            if (!res.ok) {
                console.warn(`[push] Expo refused ${batch.length} notice(s): ${res.status}`);
                continue;
            }
            const body = await res.json() as {data?: Array<{status?: string; details?: {error?: string}}>};
            const gone = goneTokens(batch, body.data ?? []);
            if (gone.length) await prisma.pushDevice.deleteMany({where: {token: {in: gone}}});
        } catch (e) {
            console.warn('[push] Sending failed:', e);
        }
    }
}

/** Sends `notice` to these volunteers' phones, those whose preference `pref` is on. */
async function pushTo(userIds: string[], notice: PushNotice, pref: keyof NotificationPreferences, options: {throttle?: boolean; badge?: boolean} = {}) {
    const ids = [...new Set(userIds)];
    if (!ids.length) return;
    const tokens = await tokensOf(ids);
    const withPhone = ids.filter(id => tokens.has(id));
    if (!withPhone.length) return;
    const prefs = await preferencesOf(withPhone);
    const now = Date.now();
    const recipients = withPhone
        .filter(id => prefs.get(id)?.[pref])
        .filter(id => options.throttle === false || throttle.allow(`${id}:${notice.key}`, now));
    // About my écoutes: the app icon shows how many have unread messages
    const badges = new Map<string, number>();
    if (options.badge) {
        for (const id of recipients) badges.set(id, (await unreadEcoutes(id)).length);
    }
    const messages = recipients.flatMap(id => expoMessages(tokens.get(id) ?? [], notice, badges.get(id)));
    if (messages.length) await send(messages);
}

/** Runs a push in the background: a failure never reaches the request that caused it. */
const background = (task: () => Promise<void>) => {
    void task().catch(e => console.warn('[push]', e));
};

/** A message in an écoute: its volunteer, unless they wrote it. `authorId` is null for the visitor. */
export function pushTicketMessage(channelId: string, authorId: string | null) {
    background(async () => {
        const ticket = await prisma.ticket.findUnique({where: {channelId}, select: {id: true, assignedUserId: true, statusName: true}});
        if (!ticket?.assignedUserId || ticket.statusName !== 'started' || ticket.assignedUserId === authorId) return;
        await pushTo([ticket.assignedUserId], ticketMessageNotice(ticket.id, channelId), 'ticketMessage', {badge: true});
    });
}

/** An écoute assigned to someone, unless they took it themselves. */
export function pushTicketAssigned(ticketId: number, channelId: string, assigneeId: string, byUserId: string) {
    if (assigneeId === byUserId) return;
    background(() => pushTo([assigneeId], ticketAssignedNotice(ticketId, channelId), 'ticketAssigned', {throttle: false, badge: true}));
}

/** Those who may assign écoutes, registered (and accepted) for a permanence in progress, with a phone. */
async function managersOnDuty(): Promise<string[]> {
    const now = new Date();
    const registrations = await prisma.eventRegistration.findMany({
        where: {
            status: 'confirmed',
            OR: [
                {roleSlot: {event: {start: {lte: now}, end: {gte: now}}}},
                {event: {start: {lte: now}, end: {gte: now}}},
            ],
            user: {pushDevices: {some: {}}},
        },
        select: {userId: true},
    });
    const managers: string[] = [];
    for (const id of new Set(registrations.map(r => r.userId))) {
        if (hasPermission(await getUserPermissions(id), 'tickets.attribute')) managers.push(id);
    }
    return managers;
}

/** A new écoute waiting: the managers on duty. */
export function pushTicketOpened(ticketId: number | undefined, channelId: string) {
    background(async () => pushTo(await managersOnDuty(), ticketOpenedNotice(ticketId, channelId), 'ticketOpened'));
}

export function spectateRequestedNotice(name: string): PushNotice {
    return {
        title: 'Demande d’observation',
        body: `${name} (en formation) demande à observer une écoute.`,
        data: {kind: 'spectate'},
        key: 'spectate:requests',
    };
}

export function spectateApprovedNotice(reference: string, channelId: string): PushNotice {
    return {
        title: 'Observation acceptée',
        body: `Vous pouvez observer l'écoute n°${reference}, en lecture seule.`,
        data: {kind: 'ticket', channelId},
        key: `spectate:${channelId}`,
    };
}

/** A trainee asks to observe: the managers on duty, who choose the écoute. */
export function pushSpectateRequested(name: string) {
    background(async () => pushTo(await managersOnDuty(), spectateRequestedNotice(name), 'ticketOpened'));
}

/** Approved: the trainee opens the écoute from the notice. */
export function pushSpectateApproved(userId: string, reference: string, channelId: string) {
    background(() => pushTo([userId], spectateApprovedNotice(reference, channelId), 'ticketAssigned', {throttle: false}));
}


/** Permanence reminders, at each volunteer's chosen lead, once each (even across restarts). */
export async function sendDueReminders(now = Date.now()) {
    const events = await prisma.event.findMany({
        where: {start: {gte: new Date(now - LATE_MS), lte: new Date(now + MAX_LEAD_MINUTES * 60_000)}},
        select: {
            id: true, title: true, start: true,
            roleSlots: {select: {registrations: {where: {status: 'confirmed'}, select: {userId: true}}}},
            registrations: {where: {status: 'confirmed'}, select: {userId: true}},
        },
    });
    for (const event of events) {
        const registered = [...new Set([
            ...event.roleSlots.flatMap(s => s.registrations.map(r => r.userId)),
            ...event.registrations.map(r => r.userId),
        ])];
        if (!registered.length) continue;
        const tokens = await tokensOf(registered);
        const withPhone = registered.filter(id => tokens.has(id));
        if (!withPhone.length) continue;
        const prefs = await preferencesOf(withPhone);
        for (const userId of withPhone) {
            const p = prefs.get(userId)!;
            if (!p.permanenceStart || !reminderDue(event.start, p.permanenceLead, now)) continue;
            // Recorded first: two API instances, or a restart, never send it twice
            const recorded = await prisma.permanenceReminder.createMany({data: [{eventId: event.id, userId}], skipDuplicates: true});
            if (recorded.count === 0) continue;
            await send(expoMessages(tokens.get(userId) ?? [], permanenceNotice(event, now)));
        }
    }
}

export function startPermanenceReminders() {
    const run = () => sendDueReminders().catch(e => console.warn('[push] reminders:', e));
    void run();
    return setInterval(run, REMINDER_CHECK_MS);
}
