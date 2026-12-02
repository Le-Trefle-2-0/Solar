/**
 * A member's status, as on Discord: online, idle or do not disturb, chosen from their account card
 * (bottom left), for a while (24 h at most). Once its time is up, the member is
 * online again: every screen works that out from `until`, nothing has to be sent then.
 */
export type PresenceStatus = "online" | "idle" | "dnd";

export type Presence = {status: PresenceStatus; until: number | null};

export const ONLINE: Presence = {status: "online", until: null};

export const PRESENCE_STATUSES: {value: PresenceStatus; label: string; dot: string}[] = [
    {value: "online", label: "En ligne", dot: "bg-emerald-500"},
    {value: "idle", label: "Absent", dot: "bg-amber-400"},
    {value: "dnd", label: "Ne pas déranger", dot: "bg-red-500"},
];

/** How long a status lasts, in minutes: 24 h at most, always back online in the end. */
export const PRESENCE_DURATIONS: {minutes: number; label: string}[] = [
    {minutes: 30, label: "30 minutes"},
    {minutes: 60, label: "1 heure"},
    {minutes: 180, label: "3 heures"},
    {minutes: 480, label: "8 heures"},
    {minutes: 1440, label: "24 heures"},
];

export const DEFAULT_PRESENCE_MINUTES = 60;

export const MAX_PRESENCE_MINUTES = 24 * 60;

export function isPresenceStatus(value: unknown): value is PresenceStatus {
    return value === "online" || value === "idle" || value === "dnd";
}

/** The status in force at `now`: online once its time is up. */
export function effectivePresence(presence: Presence | null | undefined, now = Date.now()): Presence {
    if (!presence || presence.status === "online") return ONLINE;
    // Absent and Ne pas déranger always have an end: without one (never set so), online
    if (presence.until === null || presence.until <= now) return ONLINE;
    return presence;
}

export function presenceLook(status: PresenceStatus) {
    return PRESENCE_STATUSES.find(s => s.value === status) ?? PRESENCE_STATUSES[0];
}

/** "jusqu'à 14:30", or "jusqu'à demain 09:00" past midnight */
export function presenceUntilLabel(until: number | null, now = Date.now()): string | null {
    if (until === null) return null;
    const end = new Date(until);
    const time = end.toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit"});
    return new Date(now).toDateString() === end.toDateString() ? `jusqu'à ${time}` : `jusqu'à demain ${time}`;
}
