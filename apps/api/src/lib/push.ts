import {prisma} from '../prisma.js';
import {DEFAULT_PREFERENCES, type NotificationPreferences} from '../routes/v1/notifications.js';
import {getActor, getUserPermissions, hasPermission} from './permissions.js';
import {type BugNotice, bugNoticeText} from './bugReportNotice.js';
import {canHandleTickets} from './presence.js';
import {gapsOf, gapStage, planningGapNotice, type ReinforcementKind, reinforcementNotice, reinforcementWanted, transmissionNotice, transmissionStage} from './pushReminders.js';
import {activeManagerIds} from './activeManagers.js';
import {unreadEcoutes} from './unread.js';
import {type NoticeKind, parseDaysOff, silences} from './quietTime.js';
import {quietReasons} from './quietUsers.js';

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

/** What the app opens when a notice is tapped (apps/mobile/src/lib/notifications.tsx). */
export type NoticeData =
    | {kind: 'ticket'; channelId: string}
    | {kind: 'permanence'; eventId: string}
    | {kind: 'spectate'}
    | {kind: 'transmission'; channelId: string}
    | {kind: 'planning'; eventId: string}
    /** Permanences deleted, or several changed at once: the app opens the planning (#328, #329) */
    | {kind: 'planningChanged'}
    /** `voice`: a voice reinforcement */
    | {kind: 'reinforcement'; eventId: string; voice?: boolean}
    | {kind: 'direct'; channelId: string}
    /** A problem the member reported, taken up or fixed: the app opens nothing in particular */
    | {kind: 'bugReport'};

export interface PushNotice {
    title: string;
    body: string;
    /** What the app opens when the notice is tapped */
    data: NoticeData;
    /** Groups notices on the phone (one thread per écoute) and throttles them */
    key: string;
    /** The buttons the phone shows under the notice (categories registered by the app) */
    categoryId?: 'ticket-message' | 'ticket-waiting' | 'transmission' | 'reinforcement';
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
    categoryId?: PushNotice['categoryId'];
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
        categoryId: 'ticket-message',
    };
}

/**
 * A direct message: who wrote, never what (it shows on the lock screen). The phone app has no
 * conversations yet: opening it lands on its home screen.
 */
export function directMessageNotice(authorName: string, channelId: string): PushNotice {
    return {
        title: 'Message privé',
        body: `${authorName} vous a écrit.`,
        data: {kind: 'direct', channelId},
        key: `direct:${channelId}`,
    };
}

export function directCallNotice(callerName: string, channelId: string): PushNotice {
    return {
        title: 'Appel',
        body: `${callerName} vous appelle.`,
        data: {kind: 'direct', channelId},
        key: `call:${channelId}`,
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
        categoryId: 'ticket-waiting',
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
        ...(notice.categoryId ? {categoryId: notice.categoryId} : {}),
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
    for (const row of rows) byUser.set(row.userId, {...DEFAULT_PREFERENCES, ...row, daysOff: parseDaysOff(row.daysOff)});
    return byUser;
}

/** How long after the desktop app's last sign of life the phone stays quiet (it says so every minute). */
export const DESKTOP_FRESH_MS = 3 * 60 * 1000;

/** Whether the desktop app, seen open at `seenAt`, still counts as open at `now`. */
export const desktopOpen = (seenAt: Date | null | undefined, now: number) => !!seenAt && now - seenAt.getTime() < DESKTOP_FRESH_MS;

/** Of these volunteers, those whose desktop app is open: it shows them the notice itself. */
async function withDesktopOpen(userIds: string[], now = Date.now()): Promise<Set<string>> {
    if (!userIds.length) return new Set();
    const rows = await prisma.notificationPreference.findMany({
        where: {userId: {in: userIds}, desktopSeenAt: {gte: new Date(now - DESKTOP_FRESH_MS)}},
        select: {userId: true, desktopSeenAt: true},
    });
    return new Set(rows.filter(r => desktopOpen(r.desktopSeenAt, now)).map(r => r.userId));
}

/**
 * "Ne pas déranger" (the status chosen on the website, apps/web/lib/presence.ts) in force at `now`:
 * direct messages and permanence reminders stay silent, écoutes always reach the phone.
 */
export function doNotDisturb(presence: string | null | undefined, until: Date | null | undefined, now: number): boolean {
    return presence === 'dnd' && !!until && until.getTime() > now;
}

/**
 * Of these volunteers, those Solar leaves alone now for this kind of notice: Ne pas déranger (by
 * hand, quiet hours, a day off) or outside their permanences (lib/quietTime.ts).
 */
async function leftAlone(userIds: string[], kind: NoticeKind, now = Date.now()): Promise<Set<string>> {
    const reasons = await quietReasons(userIds, now);
    return new Set([...reasons].filter(([, reason]) => silences(reason, kind)).map(([id]) => id));
}

/** How long a phone registered without its sign-in still receives notices */
const UNLINKED_DEVICE_MS = 30 * 24 * 60 * 60 * 1000;

async function tokensOf(userIds: string[]): Promise<Map<string, string[]>> {
    // A phone follows the sign-in that registered it (deleted with it). One registered before that
    // link existed counts for a month at most: the app registers again, with its sign-in, at launch
    const devices = await prisma.pushDevice.findMany({
        where: {
            userId: {in: userIds},
            OR: [{sessionId: {not: null}}, {updatedAt: {gt: new Date(Date.now() - UNLINKED_DEVICE_MS)}}],
        },
        select: {userId: true, token: true},
    });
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
async function pushTo(userIds: string[], notice: PushNotice, pref: keyof NotificationPreferences, options: {throttle?: boolean; badge?: boolean; quiet?: NoticeKind} = {}) {
    const ids = [...new Set(userIds)];
    if (!ids.length) return;
    const tokens = await tokensOf(ids);
    // Never to an account that may no longer act (banned, closed, documents blocked)
    const withPhone: string[] = [];
    for (const id of ids) if (tokens.has(id) && await getActor(id)) withPhone.push(id);
    if (!withPhone.length) return;
    const prefs = await preferencesOf(withPhone);
    const now = Date.now();
    // What the desktop app shows itself: not on the phone too while it is open
    const desktop = await withDesktopOpen(withPhone, now);
    const quiet = options.quiet ? await leftAlone(withPhone, options.quiet, now) : new Set<string>();
    const recipients = withPhone
        .filter(id => prefs.get(id)?.[pref])
        .filter(id => !desktop.has(id))
        .filter(id => !quiet.has(id))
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

/** A direct message, to the other member of the conversation. */
export function pushDirectMessage(recipientId: string, authorName: string, channelId: string) {
    background(() => pushTo([recipientId], directMessageNotice(authorName, channelId), 'directMessage', {quiet: 'addressed'}));
}

/** A call in a private conversation, to the one called: every time, like a ringing phone. */
export function pushDirectCall(recipientId: string, callerName: string, channelId: string) {
    background(() => pushTo([recipientId], directCallNotice(callerName, channelId), 'directMessage', {throttle: false, quiet: 'addressed'}));
}

/** An écoute assigned to someone, unless they took it themselves. */
export function pushTicketAssigned(ticketId: number, channelId: string, assigneeId: string, byUserId: string) {
    if (assigneeId === byUserId) return;
    background(() => pushTo([assigneeId], ticketAssignedNotice(ticketId, channelId), 'ticketAssigned', {throttle: false, badge: true}));
}

/**
 * The active managers of the permanence (#334). With none yet, those who may assign écoutes,
 * registered (and accepted) for a permanence in progress: told that an écoute waits (its number
 * only), so one of them takes the role; the écoute itself stays closed to them until then.
 */
async function managersOnDuty(): Promise<string[]> {
    // An active manager still able to assign écoutes (a role changed since keeps the row)
    const active: string[] = [];
    for (const id of await activeManagerIds()) {
        if (hasPermission(await getUserPermissions(id), 'tickets.attribute')) active.push(id);
    }
    if (active.length) return active;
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

export function spectateApprovedNotice(permanenceChannelId: string): PushNotice {
    return {
        title: 'Observation acceptée',
        body: 'Vous pouvez observer les écoutes de la permanence, en lecture seule.',
        data: {kind: 'spectate'},
        key: `spectate:${permanenceChannelId}`,
    };
}

/** The volunteer in a voice écoute asks for support: the managers on duty and the holders of tickets.voice_support */
export function voiceSupportNotice(ticketId: number, channelId: string, name: string): PushNotice {
    return {
        title: 'Demande de soutien',
        body: `${name} demande du soutien sur l'appel de l'écoute n°${reference(ticketId)}.`,
        data: {kind: 'ticket', channelId},
        key: `support:${channelId}`,
    };
}

export function pushVoiceSupportRequested(userIds: string[], ticketId: number, channelId: string, name: string) {
    if (!userIds.length) return;
    background(() => pushTo(userIds, voiceSupportNotice(ticketId, channelId, name), 'ticketOpened', {throttle: false}));
}

/** A trainee asks to observe: the active managers, who approve. */
export function pushSpectateRequested(name: string) {
    background(async () => pushTo(await managersOnDuty(), spectateRequestedNotice(name), 'ticketOpened'));
}

/** A permanence of theirs cancelled, restored or deleted (planningNotices.ts); the e-mail reaches them anyway. */
export async function pushPlanningChange(userId: string, notice: PushNotice) {
    await pushTo([userId], notice, 'permanenceStart', {throttle: false}).catch(e => console.warn('[push]', e));
}

/** A problem this member reported was taken up or fixed (lib/bugReportSync.ts) */
export function pushBugReport(userId: string, notice: BugNotice) {
    const {title, body} = bugNoticeText(notice);
    background(() => pushTo([userId], {title, body, data: {kind: 'bugReport'}, key: `bug-report-${notice.kind}`}, 'bugReports', {throttle: false, quiet: 'planning'}));
}

/** Approved: the trainee follows every open écoute of the permanence (#335). */
export function pushSpectateApproved(userId: string, permanenceChannelId: string) {
    background(() => pushTo([userId], spectateApprovedNotice(permanenceChannelId), 'ticketAssigned', {throttle: false}));
}


/** Permanence reminders, at each volunteer's chosen lead, once each (even across restarts). */
export async function sendDueReminders(now = Date.now()) {
    const events = await prisma.event.findMany({
        where: {start: {gte: new Date(now - LATE_MS), lte: new Date(now + MAX_LEAD_MINUTES * 60_000)}, cancelledAt: null},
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
        // The desktop app announces permanences too
        const desktop = await withDesktopOpen(withPhone, now);
        // Only Ne pas déranger chosen by hand: a day off or the night do not hide one's own permanence
        const quiet = await leftAlone(withPhone, 'reminder', now);
        for (const userId of withPhone) {
            const p = prefs.get(userId)!;
            if (!p.permanenceStart || !reminderDue(event.start, p.permanenceLead, now)) continue;
            if (desktop.has(userId)) continue;
            // Recorded first: two API instances, or a restart, never send it twice
            const recorded = await prisma.permanenceReminder.createMany({data: [{eventId: event.id, userId}], skipDuplicates: true});
            if (recorded.count === 0) continue;
            // Ne pas déranger: recorded but not sent, as on the website (not kept for later)
            if (quiet.has(userId)) continue;
            await send(expoMessages(tokens.get(userId) ?? [], permanenceNotice(event, now)));
        }
    }
}

/** Records a notice under its key; false when it was already sent (by this instance or another). */
async function once(key: string): Promise<boolean> {
    const recorded = await prisma.pushSentOnce.createMany({data: [{key}], skipDuplicates: true});
    return recorded.count > 0;
}

/** How far back a closed écoute still gets reminders: older ones predate this feature, or were left for good. */
const TRANSMISSION_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * The volunteer of an écoute ended without its transmission: reminded 30 minutes, then 24 hours
 * after the server first saw it closed (an écoute records no closing time of its own).
 */
export async function sendTransmissionReminders(now = Date.now()) {
    const tickets = await prisma.ticket.findMany({
        where: {statusName: 'closed', assignedUserId: {not: null}, channelId: {not: null}, updatedAt: {gte: new Date(now - TRANSMISSION_WINDOW_MS)}},
        select: {id: true, channelId: true, assignedUserId: true},
    });
    if (!tickets.length) return;
    const seenKey = (id: number) => `transmission:${id}:seen`;
    await prisma.pushSentOnce.createMany({data: tickets.map(t => ({key: seenKey(t.id)})), skipDuplicates: true});
    const seen = new Map((await prisma.pushSentOnce.findMany({where: {key: {in: tickets.map(t => seenKey(t.id))}}}))
        .map(r => [r.key, r.sentAt.getTime()]));
    const userIds = [...new Set(tickets.map(t => t.assignedUserId!))];
    const tokens = await tokensOf(userIds);
    const prefs = await preferencesOf(userIds.filter(id => tokens.has(id)));
    // The night, a day off: not now, and not recorded either, so it comes once they are back
    const quiet = await leftAlone(userIds.filter(id => tokens.has(id)), 'planning', now);
    for (const t of tickets) {
        const userId = t.assignedUserId!;
        const stage = transmissionStage(seen.get(seenKey(t.id)) ?? now, now);
        if (!stage || !tokens.has(userId) || !prefs.get(userId)?.transmissionReminder || quiet.has(userId)) continue;
        if (!await once(`transmission:${t.id}:${stage}:${userId}`)) continue;
        await send(expoMessages(tokens.get(userId) ?? [], transmissionNotice(t.id, t.channelId!, stage)));
    }
}

/** How far ahead permanences are checked for unfilled roles. */
const GAPS_AHEAD_MS = 48 * 60 * 60 * 1000;

/** Those who open permanences, with a phone and the alert on. */
async function planners(): Promise<Map<string, string[]>> {
    const users = await prisma.user.findMany({where: {pushDevices: {some: {}}}, select: {id: true}});
    const ids: string[] = [];
    for (const u of users) {
        if (hasPermission(await getUserPermissions(u.id), 'permanence.open')) ids.push(u.id);
    }
    if (!ids.length) return new Map();
    const prefs = await preferencesOf(ids);
    const tokens = await tokensOf(ids.filter(id => prefs.get(id)?.planningGaps));
    return tokens;
}

/**
 * Permanences in the next 48 hours with roles still missing volunteers: those who open
 * permanences hear of it once at 48 hours, and again at 12 hours if still missing.
 */
export async function sendPlanningGapAlerts(now = Date.now()) {
    const events = await prisma.event.findMany({
        where: {start: {gt: new Date(now), lte: new Date(now + GAPS_AHEAD_MS)}, cancelledAt: null},
        select: {
            id: true, title: true, start: true,
            roleSlots: {select: {role: true, goalCount: true, registrations: {where: {status: 'confirmed'}, select: {id: true}}}},
        },
    });
    const withGaps = events
        .map(e => ({event: e, gaps: gapsOf(e.roleSlots.map(s => ({role: s.role, goal: s.goalCount, filled: s.registrations.length})))}))
        .filter(e => e.gaps.length > 0);
    if (!withGaps.length) return;
    const recipients = await planners();
    // The night, a day off: not now, and not recorded, so the alert comes once they are back
    const quiet = await leftAlone([...recipients.keys()], 'planning', now);
    for (const {event, gaps} of withGaps) {
        const stage = gapStage(event.start.getTime(), now);
        if (!stage) continue;
        for (const [userId, phoneTokens] of recipients) {
            if (quiet.has(userId)) continue;
            // A permanence created late: the 48-hour alert is not sent after the 12-hour one
            if (stage === '12h') await once(`gaps:${event.id}:48h:${userId}`);
            if (!await once(`gaps:${event.id}:${stage}:${userId}`)) continue;
            await send(expoMessages(phoneTokens, planningGapNotice(event, gaps)));
        }
    }
}

/** Between two reinforcement calls for the same permanence. */
export const REINFORCEMENT_COOLDOWN_MS = 10 * 60 * 1000;

export type ReinforcementResult = {sent: number} | {retryAt: Date};

/** Who a reinforcement of this kind may reach: those who may take écoutes; voice ones only for those who may take voice écoutes. */
export function mayAnswerReinforcement(permissions: string[], kind: ReinforcementKind): boolean {
    if (!canHandleTickets(permissions)) return false;
    return kind !== 'voice' || hasPermission(permissions, 'tickets.launch_voice');
}

/**
 * A manager calls for reinforcement: every volunteer who may take écoutes, with a phone, not
 * already present, and who has not turned the calls off or paused them. A voice reinforcement only
 * reaches those who may take voice écoutes and said they are available for one. Once every ten
 * minutes per permanence and kind at most. Sent even when their desktop app is open: it is an urgent call.
 */
export async function callReinforcement(event: {id: string; title: string}, now = Date.now(), kind: ReinforcementKind = 'classic'): Promise<ReinforcementResult> {
    const prefix = `reinforcement:${event.id}:`;
    // Keys "reinforcement:<event>:<time>" and "reinforcement:<event>:voice:<time>" (the event stays second, for the statistics)
    const voicePrefix = `${prefix}voice:`;
    const last = await prisma.pushSentOnce.findFirst({
        where: kind === 'voice'
            ? {key: {startsWith: voicePrefix}}
            : {AND: [{key: {startsWith: prefix}}, {NOT: {key: {startsWith: voicePrefix}}}]},
        orderBy: {sentAt: 'desc'},
    });
    if (last && now - last.sentAt.getTime() < REINFORCEMENT_COOLDOWN_MS) return {retryAt: new Date(last.sentAt.getTime() + REINFORCEMENT_COOLDOWN_MS)};
    if (!await once(`${kind === 'voice' ? voicePrefix : prefix}${now}`)) return {retryAt: new Date(now + REINFORCEMENT_COOLDOWN_MS)};

    const present = new Set((await prisma.permanencePresence.findMany({where: {eventId: event.id, leftAt: null}, select: {userId: true}})).map(p => p.userId));
    const users = (await prisma.user.findMany({where: {pushDevices: {some: {}}}, select: {id: true}})).map(u => u.id).filter(id => !present.has(id));
    const able: string[] = [];
    for (const id of users) {
        if (mayAnswerReinforcement(await getUserPermissions(id), kind)) able.push(id);
    }
    const prefs = await preferencesOf(able);
    // Not those resting: the night, a day off, Ne pas déranger
    const resting = await leftAlone(able, 'planning', now);
    const recipients = able.filter(id => reinforcementWanted(prefs.get(id)!, now, kind) && !resting.has(id));
    if (!recipients.length) return {sent: 0};
    const waiting = await prisma.ticket.count({where: {statusName: 'waiting'}});
    const tokens = await tokensOf(recipients);
    const notice = reinforcementNotice(event, waiting, kind);
    await send(recipients.flatMap(id => expoMessages(tokens.get(id) ?? [], notice)));
    return {sent: recipients.length};
}

export function startPermanenceReminders() {
    const run = async () => {
        await sendDueReminders().catch(e => console.warn('[push] reminders:', e));
        await sendTransmissionReminders().catch(e => console.warn('[push] transmissions:', e));
        await sendPlanningGapAlerts().catch(e => console.warn('[push] planning gaps:', e));
    };
    void run();
    return setInterval(() => void run(), REMINDER_CHECK_MS);
}
