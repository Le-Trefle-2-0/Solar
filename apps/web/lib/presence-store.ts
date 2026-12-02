"use client";

import {useEffect, useState, useSyncExternalStore} from "react";
import {listPresencesAction} from "@/app/actions/presence";
import {effectivePresence, isPresenceStatus, type Presence} from "@/lib/presence";

/**
 * Members' statuses (only those not online), shared by the account card and the chat: loaded once,
 * then kept up to date by the "userPresence" events and the member's own changes.
 */
let presences: Record<string, Presence> = {};
let loaded: Promise<void> | null = null;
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
    }, []);
    return useSyncExternalStore(subscribe, () => presences, () => presences);
}

export function presenceOf(map: Record<string, Presence>, userId: string | undefined, now = Date.now()): Presence {
    return effectivePresence(userId ? map[userId] : undefined, now);
}

/**
 * "Ne pas déranger" is in force for this member: direct messages, mentions and permanence
 * reminders stay silent (sound and desktop notice). Écoutes always ring.
 */
export function isDoNotDisturb(userId: string | undefined, now = Date.now()): boolean {
    return presenceOf(presences, userId, now).status === "dnd";
}
