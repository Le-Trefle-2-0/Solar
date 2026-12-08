import {prisma} from '../prisma.js';
import {
    defaultDiscordDeps,
    DiscordProfileError,
    downloadAvatar,
    fetchDiscordFullProfile,
    fetchGuildMember,
} from './discordProfiles.js';
import {canReadWithSignIn, fetchProfileWithSignIn} from './discordOAuth.js';

/**
 * A member's profile following their Discord account, when they turn it on (Paramètres > Profil):
 * the pseudo (displayUsername), the photo and the banner. Discord is only read: with the access
 * their own Discord sign-in gave Solar, or else with the association's bot. When the bot is on the
 * association's server, the member's profile there (server nickname, avatar, banner) wins over the
 * account's own. Nothing of Solar is sent there, and the full name, the membership details and the
 * username used to sign in are never touched.
 *
 * Each field can be set by hand meanwhile (discordSyncName / Image / Banner turned off by the
 * profile update, see apps/web/lib/discordSyncFields.ts): the sync then leaves it alone until the
 * member resyncs it.
 *
 * Synced when turned on, on demand, and every DISCORD_PROFILE_SYNC_MINUTES minutes (10 by default),
 * so a change on Discord reaches Solar within that time.
 */

const MAX_BANNER_BYTES = 3 * 1024 * 1024;

export type SyncedProfile = {
    /** Which fields follow Discord */
    discordSyncName: boolean;
    discordSyncImage: boolean;
    discordSyncBanner: boolean;
    displayUsername: string | null;
    image: string | null;
    banner: string | null;
    discordAvatarHash: string | null;
    discordBannerHash: string | null;
};

export type ProfileUpdate = {
    displayUsername?: string;
    image?: string;
    banner?: string | null;
    discordAvatarHash?: string;
    discordBannerHash?: string | null;
    discordSyncedAt: Date;
    discordSyncError: string | null;
};

export type FullProfile = Awaited<ReturnType<typeof fetchDiscordFullProfile>>;

/**
 * What a sync changes: only the fields that follow Discord, images only when Discord's changed (or
 * `force`), the banner removed with Discord's.
 */
export async function planProfileSync(
    current: SyncedProfile,
    profile: FullProfile,
    download: (url: string, maxBytes?: number) => Promise<string>,
    {force = false, now = new Date()}: {force?: boolean; now?: Date} = {},
): Promise<ProfileUpdate> {
    const update: ProfileUpdate = {discordSyncedAt: now, discordSyncError: null};
    if (current.discordSyncName && profile.displayName && profile.displayName !== current.displayUsername) update.displayUsername = profile.displayName;
    if (current.discordSyncImage && (force || !current.image || profile.avatarHash !== current.discordAvatarHash)) {
        update.image = await download(profile.avatarUrl);
        update.discordAvatarHash = profile.avatarHash;
    }
    if (!current.discordSyncBanner) return update;
    if (!profile.banner) {
        if (current.banner || current.discordBannerHash) {
            update.banner = null;
            update.discordBannerHash = null;
        }
    } else if (force || !current.banner || profile.banner.hash !== current.discordBannerHash) {
        update.banner = await download(profile.banner.url, MAX_BANNER_BYTES);
        update.discordBannerHash = profile.banner.hash;
    }
    return update;
}

const errorText = (e: unknown) => (e instanceof DiscordProfileError ? e.message : 'Synchronisation impossible');

/** The Discord account linked to a member (Paramètres > Comptes associés), with its sign-in access. */
export async function discordAccountOf(userId: string) {
    return prisma.account.findFirst({
        where: {userId, providerId: 'discord'},
        select: {id: true, accountId: true, accessToken: true, refreshToken: true, accessTokenExpiresAt: true},
    });
}

/** Syncs one member. A failure keeps their current profile and records why. */
export async function syncUserFromDiscord(userId: string, {force = false} = {}) {
    const user = await prisma.user.findUnique({
        where: {id: userId},
        select: {
            id: true, discordSync: true, discordSyncName: true, discordSyncImage: true, discordSyncBanner: true,
            displayUsername: true, image: true, banner: true, discordAvatarHash: true, discordBannerHash: true,
        },
    });
    if (!user?.discordSync) return null;
    // Every field set by hand: nothing to ask Discord
    if (!user.discordSyncName && !user.discordSyncImage && !user.discordSyncBanner) {
        return prisma.user.update({where: {id: userId}, data: {discordSyncedAt: new Date(), discordSyncError: null}, select: SYNC_STATE});
    }
    const account = await discordAccountOf(userId);
    // Discord unlinked since: the sync stops, the profile stays as it is
    if (!account) {
        return prisma.user.update({
            where: {id: userId},
            data: {discordSync: false, discordSyncError: 'Compte Discord dissocié : synchronisation arrêtée'},
            select: SYNC_STATE,
        });
    }
    let update: ProfileUpdate;
    try {
        // Their profile on the association's server first, when the bot is there (null otherwise)
        const deps = await defaultDiscordDeps();
        const member = await fetchGuildMember(account.accountId, deps);
        // The member's own sign-in first; the bot when it cannot (and it is set up)
        let profile: FullProfile;
        try {
            if (!canReadWithSignIn(account)) throw new DiscordProfileError('not_found', 'Reconnectez votre compte Discord (Paramètres > Comptes associés)');
            profile = await fetchProfileWithSignIn(account, undefined, {guildId: deps.guildId, member});
        } catch (signInError) {
            if (!deps.token) throw signInError;
            profile = await fetchDiscordFullProfile(account.accountId, deps, member);
        }
        update = await planProfileSync(user, profile, (url, maxBytes) => downloadAvatar(url, {fetch}, maxBytes), {force});
    } catch (e) {
        if (!(e instanceof DiscordProfileError)) console.error('[profile] Discord sync failed:', (e as Error).message);
        update = {discordSyncedAt: new Date(), discordSyncError: errorText(e)};
    }
    return prisma.user.update({where: {id: userId}, data: update, select: SYNC_STATE});
}

export const SYNC_STATE = {
    discordSync: true, discordSyncName: true, discordSyncImage: true, discordSyncBanner: true,
    discordSyncedAt: true, discordSyncError: true,
} as const;

/** Every member who turned it on, one after the other (Discord rate limits). */
export async function syncAllUsersFromDiscord() {
    const users = await prisma.user.findMany({where: {discordSync: true}, select: {id: true}});
    let failed = 0;
    for (const {id} of users) {
        const updated = await syncUserFromDiscord(id).catch(() => null);
        if (!updated || updated.discordSyncError) failed++;
        await new Promise(r => setTimeout(r, 300));
    }
    return {total: users.length, failed};
}

let timer: NodeJS.Timeout | null = null;

export function startUserDiscordSync() {
    if (timer) return;
    const minutes = Math.max(2, Number(process.env.DISCORD_PROFILE_SYNC_MINUTES) || 10);
    let running = false;
    const run = async () => {
        if (running) return;
        running = true;
        try {
            const {total, failed} = await syncAllUsersFromDiscord();
            if (failed) console.warn(`[profile] Discord sync: ${total - failed}/${total} profiles up to date`);
        } catch (e) {
            console.error('[profile] Discord sync failed:', (e as Error).message);
        } finally {
            running = false;
        }
    };
    setTimeout(run, 90_000).unref();
    timer = setInterval(run, minutes * 60_000);
    timer.unref();
}
