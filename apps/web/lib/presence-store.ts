"use client";

import {useEffect, useState, useSyncExternalStore} from "react";
import {listPresencesAction} from "@/app/actions/presence";
import {effectivePresence, isPresenceStatus, type Presence} from "@/lib/presence";
import {apiFetch} from "@/lib/api";
import {PREFERENCES_CHANGED_EVENT} from "@/lib/desktop";
import {type NoticeKind, type QuietReason, silences} from "@/lib/quiet-time";

/**
 * Members' statuses (only those not online), shared by the account card and the chat: loaded once,
 * then kept up to date by the "userPresence" events and the member's own changes.
 */
let presences: Record<string, Presence> = {};
let loaded: Promise<void> | null = null;
const PRESENCES_REFRESH_MS = 5 * 60_000;
const listeners = new Set<() => void>();

function emit() {
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function setPresence(userId: string, presence: Presence) {
    const next = {...presences};
    if (presence.status === "online") delete next[userId];
    else next[userId] = presence;
    presences = next;
    emit();
}

/** A "userPresence" event from the realtime service; anything else is ignored */
export function applyPresenceEvent(payload: unknown) {
    const p = payload as {userId?: unknown; status?: unknown; until?: unknown} | null;
    if (!p || typeof p.userId !== "string" || !isPresenceStatus(p.status)) return;
    setPresence(p.userId, {status: p.status, until: typeof p.until === "number" ? p.until : null});
    // My own status, changed from another tab: what rings may have changed
    if (p.userId === ownUserId) void loadOwnQuiet();
}

export function loadPresences(force = false) {
    if (!loaded || force) {
        loaded = listPresencesAction().then(list => {
            presences = list;
            emit();
        }, () => {
            loaded = null;
        });
    }
    return loaded;
}

/** The time now, refreshed every `everyMs`: statuses past their end show as online again. */
export function useNow(everyMs = 30_000) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), everyMs);
        return () => clearInterval(timer);
    }, [everyMs]);
    return now;
}

/** Every member's status in force: look one up with `presenceOf(map, id, now)`. */
export function usePresences() {
    useEffect(() => {
        void loadPresences();
        // Quiet hours and days off begin without any event: read again now and then
        const timer = setInterval(() => void loadPresences(true), PRESENCES_REFRESH_MS);
        return () => clearInterval(timer);
    }, []);
    return useSyncExternalStore(subscribe, () => presences, () => presences);
}

export function presenceOf(map: Record<string, Presence>, userId: string | undefined, now = Date.now()): Presence {
    return effectivePresence(userId ? map[userId] : undefined, now);
}

/**
 * "Ne pas déranger" is shown for this member: chosen by hand, or their quiet hours or day off
 * (never "outside their permanences", which is theirs only). For what rings for me, see
 * silencedForMe.
 */
export function isDoNotDisturb(userId: string | undefined, now = Date.now()): boolean {
    return presenceOf(presences, userId, now).status === "dnd";
}

// ---- Whether Solar leaves me alone now (lib/quiet-time.ts): Ne pas déranger by hand, quiet
// hours, a day off, or outside my permanences. Asked from the API, which pushes the phone by the
// same rule; read again every minute, and when my settings or my status change.

export type OwnQuiet = {reason: QuietReason | null; until: number | null};

const QUIET_REFRESH_MS = 60_000;
let ownQuiet: OwnQuiet = {reason: null, until: null};
let ownUserId: string | null = null;
let quietUsers = 0;
let quietTimer: ReturnType<typeof setInterval> | null = null;
const quietListeners = new Set<() => void>();

export function loadOwnQuiet(): Promise<void> {
    return apiFetch("/v1/notifications/quiet").then((res: {success?: boolean; quiet?: OwnQuiet}) => {
        if (!res?.success || !res.quiet) return;
        if (res.quiet.reason === ownQuiet.reason && res.quiet.until === ownQuiet.until) return;
        ownQuiet = {reason: res.quiet.reason ?? null, until: res.quiet.until ?? null};
        for (const listener of quietListeners) listener();
    }, () => undefined);
}

const onPreferencesChanged = () => void loadOwnQuiet();

/** Keeps my quiet state current while something uses it; returns the cleanup. */
export function watchOwnQuiet(userId: string): () => void {
    ownUserId = userId;
    if (quietUsers++ === 0) {
        void loadOwnQuiet();
        quietTimer = setInterval(() => void loadOwnQuiet(), QUIET_REFRESH_MS);
        window.addEventListener(PREFERENCES_CHANGED_EVENT, onPreferencesChanged);
    }
    return () => {
        if (--quietUsers > 0) return;
        if (quietTimer) clearInterval(quietTimer);
        quietTimer = null;
        window.removeEventListener(PREFERENCES_CHANGED_EVENT, onPreferencesChanged);
    };
}

/** Whether this kind of notice stays silent for me now (sound, card, desktop notice). */
export function silencedForMe(kind: NoticeKind): boolean {
    return silences(ownQuiet.reason, kind);
}

/** My quiet state, for what shows it (my account card). */
export function useOwnQuiet(userId: string): OwnQuiet {
    useEffect(() => watchOwnQuiet(userId), [userId]);
    return useSyncExternalStore(
        listener => {
            quietListeners.add(listener);
            return () => quietListeners.delete(listener);
        },
        () => ownQuiet,
        () => ownQuiet,
    );
}
