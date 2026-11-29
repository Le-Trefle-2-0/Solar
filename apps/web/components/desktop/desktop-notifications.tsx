"use client";

import {useEffect, useRef} from "react";
import {useRouter} from "next/navigation";
import {useSocket} from "@/context/Socket";
import {apiFetch} from "@/lib/api";
import {isDesktop, isWindowActive, PREFERENCES_CHANGED_EVENT, showNotification} from "@/lib/desktop";
import {
    assignedEcoutes,
    DEFAULT_PREFERENCES,
    isAppPath,
    messageNotice,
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

/** Coming back to the app within this delay after a notice opens what it was about. */
const FOLLOW_MS = 2 * 60 * 1000;
const PERMANENCES_REFRESH_MS = 15 * 60 * 1000;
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

/**
 * Native notifications of the desktop app, while its window is hidden, minimized or behind
 * another one: a message in one of my écoutes, an écoute assigned to me, a permanence I am
 * registered for about to start, and, for those who may assign écoutes (`mayAttribute`), a new
 * écoute waiting while they are on a permanence. Renders nothing, and does nothing in a browser.
 */
export function DesktopNotifications({userId, mayAttribute}: { userId: string, mayAttribute: boolean }) {
    const {socket} = useSocket();
    const router = useRouter();
    const prefs = useRef<NotificationPreferences>(DEFAULT_PREFERENCES);
    const assigned = useRef<Map<string, number> | null>(null);
    const throttle = useRef(new Throttle());
    const pending = useRef<{ path: string, at: number } | null>(null);
    // My permanences in progress or coming: reminders, and whether I am on duty
    const permanences = useRef<Permanence[]>([]);
    const enabled = typeof window !== 'undefined' && isDesktop();

    // Shows a notice when the volunteer is not looking at the app, and remembers where it leads
    const notify = useRef(async (notice: Notice) => {
        if (await isWindowActive()) return debug(notice.key, 'skipped: the window is in front');
        if (!throttle.current.allow(notice.key, Date.now())) return debug(notice.key, 'skipped: shown less than a minute ago');
        const shown = await showNotification(notice.title, notice.body);
        debug(notice.key, shown ? 'shown' : 'refused by the app (see the warning above)');
        if (shown) pending.current = {path: notice.path, at: Date.now()};
    });

    // Preferences: on start, and whenever the settings page changes them
    useEffect(() => {
        if (!enabled) return;
        debug('active', {mayAttribute});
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
                const current = assignedEcoutes(res.tickets ?? [], userId);
                debug('my écoutes in progress', [...current.values()]);
                // The first list is the starting point, not news
                if (assigned.current) {
                    for (const notice of newlyAssigned(assigned.current, current, prefs.current)) void notify.current(notice);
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
        };
        const onTicketOpened = (event: TicketOpenedEvent) => {
            const isOnDuty = onDuty(permanences.current, Date.now());
            const notice = ticketOpenedNotice(event, prefs.current, mayAttribute, isOnDuty);
            if (notice) void notify.current(notice);
            else debug('new écoute', event?.ticketId, 'not notified:', {turnedOn: prefs.current.ticketOpened, mayAttribute, onDuty: isOnDuty});
        };
        void refresh();
        socket.on('updateRequest', refresh);
        socket.on('connect', refresh);
        socket.on('message', onMessage);
        socket.on('ticketOpened', onTicketOpened);
        return () => {
            cancelled = true;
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
            for (const notice of permanencesDue(permanences.current, Date.now(), prefs.current, shown)) {
                shown.add(notice.key.slice('permanence:'.length));
                saveShown(shown);
                void notify.current(notice);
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

    // Back in the app shortly after a notice: open what it was about (in-app navigation, so a
    // call in progress goes on)
    useEffect(() => {
        if (!enabled) return;
        const onFocus = () => {
            const target = pending.current;
            pending.current = null;
            if (target && Date.now() - target.at < FOLLOW_MS && isAppPath(target.path)) router.push(target.path);
        };
        window.addEventListener('focus', onFocus);
        return () => window.removeEventListener('focus', onFocus);
    }, [enabled, router]);

    return null;
}
