/**
 * A member whose profile follows Discord may still set a field by hand (Paramètres > Profil): the
 * update keeps their value and that field stops following Discord, so the next sync does not
 * overwrite it (apps/api/src/lib/userDiscordSync.ts). « Resynchroniser » makes it follow again.
 */

export type SyncedUser = {
    discordSync: boolean;
    discordSyncName: boolean;
    discordSyncImage: boolean;
    displayUsername: string | null;
    username: string | null;
    image: string | null;
};

export type FieldsStopped = {discordSyncName?: false; discordSyncImage?: false};

/** The flags an update-user turns off: a synced field given a value other than its current one. */
export function fieldsStoppedBy(current: SyncedUser | null, data: Record<string, unknown>): FieldsStopped {
    const stopped: FieldsStopped = {};
    if (!current?.discordSync) return stopped;
    const changed = (key: "displayUsername" | "username" | "image") =>
        data[key] !== undefined && (data[key] ?? null) !== current[key];
    // The username plugin copies a new username into the pseudo (displayUsername)
    if (current.discordSyncName && (changed("displayUsername") || changed("username"))) stopped.discordSyncName = false;
    if (current.discordSyncImage && changed("image")) stopped.discordSyncImage = false;
    return stopped;
}
