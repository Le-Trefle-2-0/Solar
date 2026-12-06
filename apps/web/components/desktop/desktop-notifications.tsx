"use client";

import {useEffect, useRef} from "react";
import {usePathname, useRouter} from "next/navigation";
import {useSocket} from "@/context/Socket";
import {apiFetch} from "@/lib/api";
import {applyPresenceEvent, loadPresences, silencedForMe, watchOwnQuiet} from "@/lib/presence-store";
import {isDesktop, isWindowActive, PREFERENCES_CHANGED_EVENT, showNotification} from "@/lib/desktop";
import {
    assignedEcoutes,
    DEFAULT_PREFERENCES,
    isAppPath,
    messageNotice,
    directMessageNotice,
    mentionNotice,
    type DirectMessageEvent,
    newlyAssigned,
    onDuty,
    ticketOpenedNotice,
    type MessageEvent,
    type TicketOpenedEvent,
    type Notice,
    type NotificationPreferences,
    type Permanence,
    permanencesDue,
    Throttle,
} from "@/lib/notification-rules";
import {playEvent, readSoundPrefs, REPEAT_EVERY_MS, REPEAT_FOR_MS} from "@/lib/sounds";

/** Coming back to the app within this delay after a notice opens what it was about. */
const FOLLOW_MS = 2 * 60 * 1000;
const PERMANENCES_REFRESH_MS = 15 * 60 * 1000;
/** Well within the API's 3 minutes (DESKTOP_FRESH_MS in apps/api/src/lib/push.ts). */
const DESKTOP_HEARTBEAT_MS = 60 * 1000;
const PERMANENCES_CHECK_MS = 30 * 1000;
const SHOWN_KEY = 'solar.desktop.permanencesNotified';

/**
 * Each decision, in the console (Inspect, level "Verbose"/"Debug"): why a notice was or was not
 * shown. Ids and reasons only, never content.
 */
const debug = (...args: unknown[]) => console.debug('[desktop notifications]', ...args);

function loadShown(): Set<string> {
    try {
        return new Set(JSON.parse(localStorage.getItem(SHOWN_KEY) || '[]'));
    } catch {
        return new Set();
    }
}

function saveShown(ids: Set<string>) {
    try {
        // Only the latest ones: the list would otherwise grow for good
        localStorage.setItem(SHOWN_KEY, JSON.stringify([...ids].slice(-50)));
    } catch {
        // Storage unavailable: a reminder may be shown again after a restart
    }
}

/** Two messages within this delay in the same écoute: one sound. */
const MESSAGE_SOUND_GAP_MS = 4000;

/** "Every event on" for the sounds, which have their own choices (Paramètres > Sons). */
const ALL_ON: NotificationPreferences = {...DEFAULT_PREFERENCES, ticketMessage: true, ticketAssigned: true, ticketOpened: true, permanenceStart: true};

/**
 * What happens in the app that the volunteer should know about: a message in one of my écoutes,
 * an écoute assigned to me, a permanence I am registered for about to start, and, for those who
 * may assign écoutes (`mayAttribute`), a new écoute waiting while they are on a permanence.
 *
 * - Sounds (Paramètres > Sons), in the browser and the desktop app. A new écoute's sound comes back
 *   until someone takes it; a message is silent when its conversation is already in front of me.
 * - Native notifications, in the desktop app only, while its window is hidden, minimized or
 *   behind another one.
 *
 * Renders nothing.
 */
export function DesktopNotifications({userId, mayAttribute}: { userId: string, mayAttribute: boolean }) {
    const {socket} = useSocket();
    const router = useRouter();
    const pathname = usePathname();
    /** The page in front, for "this conversation is already open": kept up to date by an effect. */
    const currentPath = useRef(pathname);
    useEffect(() => {
        currentPath.current = pathname;
    }, [pathname]);
    /** New écoutes still waiting whose sound comes back: channel id → when it first rang. */
    const ringing = useRef(new Map<string, number>());
    /** Écoutes waiting for a volunteer, from the latest list. */
    const waiting = useRef(new Set<string>());
    const lastMessageSound = useRef(new Map<string, number>());
    const prefs = useRef<NotificationPreferences>(DEFAULT_PREFERENCES);
    const assigned = useRef<Map<string, number> | null>(null);
    const throttle = useRef(new Throttle());
    const pending = useRef<{ path: string, at: number } | null>(null);
    // My permanences in progress or coming: reminders, and whether I am on duty
    const permanences = useRef<Permanence[]>([]);
    // Native notices: the desktop app only. Sounds: everywhere.
    const desktop = typeof window !== 'undefined' && isDesktop();
    const enabled = typeof window !== 'undefined';

    // Shows a notice when the volunteer is not looking at the app, and remembers where it leads
    const notify = useRef(async (notice: Notice) => {
        if (!desktop) return;
        if (await isWindowActive()) return debug(notice.key, 'skipped: the window is in front');
        if (!throttle.current.allow(notice.key, Date.now())) return debug(notice.key, 'skipped: shown less than a minute ago');
        const shown = await showNotification(notice.title, notice.body);
        debug(notice.key, shown ? 'shown' : 'refused by the app (see the warning above)');
        if (shown) pending.current = {path: notice.path, at: Date.now()};
    });

    // The desktop app tells the API it is open, every minute: while it is, the phone is not pushed
    // what the desktop app shows itself (messages, assignments, waiting écoutes, permanences).
    // Closed, or the computer asleep: the signs stop, and the phone takes over within 3 minutes.
    useEffect(() => {
        if (!desktop) return;
        const beat = () => void apiFetch('/v1/notifications/desktop-heartbeat', {method: 'POST', body: '{}'}).catch(() => undefined);
        beat();
        const timer = window.setInterval(beat, DESKTOP_HEARTBEAT_MS);
        return () => window.clearInterval(timer);
    }, [desktop]);

    // Whether Solar leaves me alone now: kept current while the app is open
    useEffect(() => {
        if (!enabled) return;
        return watchOwnQuiet(userId);
    }, [enabled, userId]);

    // Preferences: on start, and whenever the settings page changes them
    useEffect(() => {
        if (!enabled) return;
        debug('active', {mayAttribute, desktop});
        const load = () => apiFetch('/v1/notifications/preferences')
            .then(res => {
                if (res?.success) prefs.current = {...DEFAULT_PREFERENCES, ...res.preferences};
                debug('preferences', prefs.current);
            })
            .catch(e => debug('preferences not loaded, defaults used', e));
        const changed = (e: Event) => {
            const detail = (e as CustomEvent<NotificationPreferences>).detail;
            if (detail) prefs.current = {...DEFAULT_PREFERENCES, ...detail};
        };
        void load();
        window.addEventListener(PREFERENCES_CHANGED_EVENT, changed);
        return () => window.removeEventListener(PREFERENCES_CHANGED_EVENT, changed);
    }, [enabled, mayAttribute]);

    // My écoutes: the list is read again whenever the realtime service says it may have changed
    useEffect(() => {
        if (!enabled || !socket) return;
        let cancelled = false;
        const refresh = async () => {
            try {
                const res = await apiFetch('/v1/tickets');
                if (cancelled || !res?.success) return;
                const tickets = res.tickets ?? [];
                const current = assignedEcoutes(tickets, userId);
                debug('my écoutes in progress', [...current.values()]);
                // Taken since: their sound stops
                waiting.current = new Set(tickets
                    .filter((t: { statusName?: string, channelId?: string | null }) => t.statusName === 'waiting' && t.channelId)
                    .map((t: { channelId: string }) => t.channelId));
                for (const channelId of ringing.current.keys()) {
                    if (!waiting.current.has(channelId)) ringing.current.delete(channelId);
                }
                // The first list is the starting point, not news
                if (assigned.current) {
                    for (const notice of newlyAssigned(assigned.current, current, prefs.current)) void notify.current(notice);
                    if (newlyAssigned(assigned.current, current, ALL_ON).length) playEvent('ticketAssigned');
                }
                assigned.current = current;
            } catch {
                // Next updateRequest or reconnection tries again
            }
        };
        const onMessage = (message: MessageEvent) => {
            if (!assigned.current) return debug('message: my écoutes not loaded yet');
            const notice = messageNotice(message, assigned.current, userId, prefs.current);
            if (notice) void notify.current(notice);
            else debug('message in', message?.channel?.id, 'not notified: not one of my écoutes, mine, or turned off');
            // The sound: not when this conversation is the one in front of me
            const heard = messageNotice(message, assigned.current, userId, ALL_ON);
            if (heard) {
                const reading = currentPath.current === heard.path && document.visibilityState === 'visible' && document.hasFocus();
                const last = lastMessageSound.current.get(heard.key) ?? 0;
                if (!reading && Date.now() - last > MESSAGE_SOUND_GAP_MS) {
                    lastMessageSound.current.set(heard.key, Date.now());
                    playEvent('ticketMessage');
                }
            }
        };
        const onTicketOpened = (event: TicketOpenedEvent) => {
            const isOnDuty = onDuty(permanences.current, Date.now());
            const notice = ticketOpenedNotice(event, prefs.current, mayAttribute, isOnDuty);
            if (notice) void notify.current(notice);
            else debug('new écoute', event?.ticketId, 'not notified:', {turnedOn: prefs.current.ticketOpened, mayAttribute, onDuty: isOnDuty});
            if (ticketOpenedNotice(event, ALL_ON, mayAttribute, isOnDuty) && event.channelId) {
                playEvent('ticketOpened');
                ringing.current.set(event.channelId, Date.now());
                waiting.current.add(event.channelId);
            }
        };
        // A direct message for me: shown unless I am reading that conversation
        const onDirectMessage = (event: DirectMessageEvent) => {
            // Ne pas déranger (by hand, the night, a day off) or outside my permanences: silent,
            // still unread (écoutes still ring)
            if (silencedForMe('addressed')) return debug('direct message: silent, left alone');
            const notice = directMessageNotice(event, prefs.current);
            if (notice) void notify.current(notice);
            const heard = directMessageNotice(event, ALL_ON);
            if (heard) {
                const reading = currentPath.current === heard.path && document.visibilityState === 'visible' && document.hasFocus();
                const last = lastMessageSound.current.get(heard.key) ?? 0;
                if (!reading && Date.now() - last > MESSAGE_SOUND_GAP_MS) {
                    lastMessageSound.current.set(heard.key, Date.now());
                    playEvent('ticketMessage');
                }
            }
        };
        // Mentioned somewhere: shown unless I am reading that channel
        const onMention = (event: DirectMessageEvent) => {
            // In a direct conversation, the message itself is already announced
            if (event?.channelId?.startsWith('dm-')) return;
            if (silencedForMe('addressed')) return debug('mention: silent, left alone');
            const notice = mentionNotice(event, prefs.current);
            if (notice) void notify.current(notice);
            const heard = mentionNotice(event, ALL_ON);
            if (heard) {
                const reading = currentPath.current === heard.path && document.visibilityState === 'visible' && document.hasFocus();
                if (!reading) playEvent('ticketMessage');
            }
        };
        void refresh();
        socket.on('mention', onMention);
        socket.on('directMessage', onDirectMessage);
        socket.on('updateRequest', refresh);
        socket.on('connect', refresh);
        socket.on('message', onMessage);
        socket.on('ticketOpened', onTicketOpened);
        // Statuses, kept up to date here too (one's own from another tab: "Ne pas déranger")
        void loadPresences();
        socket.on('userPresence', applyPresenceEvent);
        return () => {
            socket.off('userPresence', applyPresenceEvent);
            cancelled = true;
            socket.off('directMessage', onDirectMessage);
            socket.off('mention', onMention);
            socket.off('updateRequest', refresh);
            socket.off('connect', refresh);
            socket.off('message', onMessage);
            socket.off('ticketOpened', onTicketOpened);
        };
    }, [enabled, socket, userId, mayAttribute]);

    // Permanences I am registered for: fetched regularly, checked every half minute
    useEffect(() => {
        if (!enabled) return;
        const shown = loadShown();
        const fetchPermanences = () => apiFetch('/v1/notifications/permanences')
            .then(res => {
                if (res?.success) permanences.current = res.permanences ?? [];
                debug('my permanences', permanences.current.map(p => ({id: p.id, start: p.start, end: p.end})));
            })
            .catch(() => undefined);
        const check = () => {
            // Due when the notice or the sound is on; each tells on its own choice
            for (const notice of permanencesDue(permanences.current, Date.now(), {...prefs.current, permanenceStart: true}, shown)) {
                shown.add(notice.key.slice('permanence:'.length));
                saveShown(shown);
                // Ne pas déranger chosen by hand: the reminder is skipped, not kept for later
                if (silencedForMe('reminder')) continue;
                if (prefs.current.permanenceStart) void notify.current(notice);
                playEvent('permanenceStart');
            }
        };
        void fetchPermanences().then(check);
        const refreshTimer = window.setInterval(fetchPermanences, PERMANENCES_REFRESH_MS);
        const checkTimer = window.setInterval(check, PERMANENCES_CHECK_MS);
        return () => {
            window.clearInterval(refreshTimer);
            window.clearInterval(checkTimer);
        };
    }, [enabled]);

    // A new écoute's sound comes back until someone takes it (the list says it is no longer
    // waiting), for a few minutes at most, unless turned off in Paramètres > Sons
    useEffect(() => {
        if (!enabled) return;
        const timer = window.setInterval(() => {
            const now = Date.now();
            for (const [channelId, since] of ringing.current) {
                if (!waiting.current.has(channelId) || now - since > REPEAT_FOR_MS) ringing.current.delete(channelId);
            }
            if (ringing.current.size && readSoundPrefs().repeatTicketOpened) playEvent('ticketOpened');
        }, REPEAT_EVERY_MS);
        return () => window.clearInterval(timer);
    }, [enabled]);

    // Back in the app shortly after a notice: open what it was about (in-app navigation, so a
    // call in progress goes on)
    useEffect(() => {
        if (!desktop) return;
        const onFocus = () => {
            const target = pending.current;
            pending.current = null;
            if (target && Date.now() - target.at < FOLLOW_MS && isAppPath(target.path)) router.push(target.path);
        };
        window.addEventListener('focus', onFocus);
        return () => window.removeEventListener('focus', onFocus);
    }, [desktop, router]);

    return null;
}
