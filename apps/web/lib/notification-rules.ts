/**
 * When the desktop app notifies a volunteer. Pure functions: DesktopNotifications feeds them what
 * the socket and the API say, and shows what they return.
 *
 * Notifications never carry an écoute's content (they show on the lock screen and in the
 * notification centre), only which écoute and what happened.
 */

import {channelPath} from './in-app-notices';

export interface NotificationPreferences {
    ticketMessage: boolean;
    ticketAssigned: boolean;
    /** A new écoute waiting, for those who may assign écoutes, while on a permanence */
    ticketOpened: boolean;
    permanenceStart: boolean;
    /** Minutes before a permanence starts */
    permanenceLead: number;
    /** On the phone only: an écoute of mine still waiting for its transmission */
    transmissionReminder: boolean;
    /** On the phone only: a permanence in the next 48 hours missing volunteers (those who open permanences) */
    planningGaps: boolean;
    /** On the phone: a manager on a permanence calls for reinforcement */
    reinforcementCalls: boolean;
    /** Reinforcement calls paused until then (ISO date), or null */
    reinforcementPausedUntil: string | null;
    /** Available for voice reinforcements too (those who may take voice écoutes) */
    reinforcementVoice: boolean;
    /** A direct message from another member, or a mention */
    directMessage: boolean;
    /** Mentions and direct messages only during my permanences (digital well-being) */
    onDutyOnly: boolean;
    /** Ne pas déranger every day from quietStart to quietEnd (minutes after midnight, Paris time) */
    quietHours: boolean;
    quietStart: number;
    quietEnd: number;
    /** Days off (ISO weekdays, 1 Monday … 7 Sunday): Ne pas déranger all day */
    daysOff: number[];
    /** The private « pense à te reposer » message */
    restReminder: boolean;
    /** A problem I reported was taken up, then fixed (on the phone) */
    bugReports: boolean;
}

export const DEFAULT_PREFERENCES: NotificationPreferences = {
    ticketMessage: true,
    ticketAssigned: true,
    ticketOpened: true,
    permanenceStart: true,
    permanenceLead: 15,
    transmissionReminder: true,
    planningGaps: true,
    reinforcementCalls: true,
    reinforcementPausedUntil: null,
    reinforcementVoice: false,
    directMessage: true,
    onDutyOnly: true,
    quietHours: true,
    quietStart: 22 * 60,
    quietEnd: 8 * 60,
    daysOff: [],
    restReminder: true,
    bugReports: true,
};

export const LEAD_OPTIONS = [0, 5, 10, 15, 30, 60] as const;

export interface TicketRow {
    id: number;
    channelId: string | null;
    assignedUserId?: string | null;
    statusName?: string | null;
}

export interface Permanence {
    id: string;
    title: string;
    start: string | Date;
    end: string | Date;
}

export interface Notice {
    /** Groups notices: one key is shown at most once per THROTTLE_MS */
    key: string;
    title: string;
    body: string;
    /** Where the app goes when the volunteer comes back to it */
    path: string;
}

/** A busy écoute sends one notice per minute at most. */
export const THROTTLE_MS = 60 * 1000;

/** The écoutes in progress assigned to the volunteer: channel id → ticket number. */
export function assignedEcoutes(tickets: TicketRow[], userId: string): Map<string, number> {
    const mine = new Map<string, number>();
    for (const t of tickets) {
        if (t.channelId && t.assignedUserId === userId && t.statusName === 'started') mine.set(t.channelId, t.id);
    }
    return mine;
}

export const ecoutePath = (channelId: string) => `/app/ticket/${encodeURIComponent(channelId)}`;

/** Écoutes assigned since the previous list. */
export function newlyAssigned(previous: Map<string, number>, current: Map<string, number>, prefs: NotificationPreferences): Notice[] {
    if (!prefs.ticketAssigned) return [];
    return [...current]
        .filter(([channelId]) => !previous.has(channelId))
        .map(([channelId, id]) => ({
            key: `assigned:${channelId}`,
            title: 'Nouvelle écoute attribuée',
            body: `L'écoute n°${id} vous a été attribuée.`,
            path: ecoutePath(channelId),
        }));
}

/** A message, as the realtime service sends it (only the fields read here). */
export interface MessageEvent {
    channel?: { id?: string } | null;
    author?: { id?: string } | null;
}

/** A message from someone else in one of the volunteer's écoutes. */
export function messageNotice(message: MessageEvent, assigned: Map<string, number>, userId: string, prefs: NotificationPreferences): Notice | null {
    if (!prefs.ticketMessage) return null;
    const channelId = message?.channel?.id;
    if (!channelId || !assigned.has(channelId)) return null;
    if (message.author?.id === userId) return null;
    return {
        key: `message:${channelId}`,
        title: 'Nouveau message',
        body: `Nouveau message dans l'écoute n°${assigned.get(channelId)}.`,
        path: ecoutePath(channelId),
    };
}

/** A direct message, as the realtime service sends it to its recipient. */
export interface DirectMessageEvent {
    channelId?: string;
    from?: { id?: string; name?: string } | null;
}

/** A direct message: who wrote, never what (notifications show on the lock screen). */
export function directMessageNotice(event: DirectMessageEvent, prefs: NotificationPreferences): Notice | null {
    if (!prefs.directMessage || !event?.channelId) return null;
    return {
        key: `direct:${event.channelId}`,
        title: 'Message privé',
        body: `${event.from?.name || 'Un membre'} vous a écrit.`,
        path: `/app/messages/${encodeURIComponent(event.channelId)}`,
    };
}

/** A mention of the member in a channel: who, never the message. Same setting as direct messages. */
export function mentionNotice(event: DirectMessageEvent, prefs: NotificationPreferences): Notice | null {
    if (!prefs.directMessage || !event?.channelId) return null;
    const channelId = event.channelId;
    return {
        key: `mention:${channelId}`,
        title: 'Mention',
        body: `${event.from?.name || 'Un membre'} vous a mentionné·e.`,
        path: channelPath(channelId),
    };
}

/** Whether one of the volunteer's permanences is in progress. */
export function onDuty(permanences: Permanence[], now: number): boolean {
    return permanences.some(p => new Date(p.start).getTime() <= now && now <= new Date(p.end).getTime());
}

/** Sent by the API when an écoute is opened (website widget or Discord). */
export interface TicketOpenedEvent {
    ticketId?: number;
    channelId?: string;
}

/**
 * A new écoute waiting for a volunteer: for those who may assign écoutes ("Attribuer des
 * écoutes"), during a permanence they are registered for.
 */
export function ticketOpenedNotice(event: TicketOpenedEvent, prefs: NotificationPreferences, mayAttribute: boolean, isOnDuty: boolean): Notice | null {
    if (!prefs.ticketOpened || !mayAttribute || !isOnDuty) return null;
    const channelId = event?.channelId;
    if (!channelId) return null;
    const which = typeof event.ticketId === 'number' ? `L'écoute n°${event.ticketId}` : 'Une écoute';
    return {
        key: `opened:${channelId}`,
        title: 'Nouvelle écoute en attente',
        body: `${which} attend d'être attribuée.`,
        path: ecoutePath(channelId),
    };
}

/** How far after its start a permanence is still announced (the app was just opened). */
const LATE_MS = 5 * 60 * 1000;

const timeFormat = new Intl.DateTimeFormat('fr-FR', {hour: '2-digit', minute: '2-digit'});

/** Permanences whose reminder is due now and was not shown yet. */
export function permanencesDue(permanences: Permanence[], now: number, prefs: NotificationPreferences, alreadyShown: Set<string>): Notice[] {
    if (!prefs.permanenceStart) return [];
    const lead = prefs.permanenceLead * 60 * 1000;
    return permanences
        .filter(p => {
            const start = new Date(p.start).getTime();
            return !alreadyShown.has(p.id) && now >= start - lead && now <= start + LATE_MS;
        })
        .map(p => {
            const start = new Date(p.start);
            const minutes = Math.round((start.getTime() - now) / 60000);
            const when = minutes > 0 ? `commence dans ${minutes} min (${timeFormat.format(start)})` : 'commence maintenant';
            return {
                key: `permanence:${p.id}`,
                title: 'Permanence',
                body: `La permanence « ${p.title} » ${when}.`,
                path: '/app/chat',
            };
        });
}

/** Keeps a notice from repeating within THROTTLE_MS. */
export class Throttle {
    private last = new Map<string, number>();

    allow(key: string, now: number): boolean {
        const previous = this.last.get(key);
        if (previous !== undefined && now - previous < THROTTLE_MS) return false;
        this.last.set(key, now);
        return true;
    }
}

/** Only paths of the app itself are followed when the volunteer comes back. */
export function isAppPath(path: string): boolean {
    return /^\/app(\/|$)/.test(path) && !path.startsWith('//');
}
