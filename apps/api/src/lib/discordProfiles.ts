/**
 * Names and photos of team members imported from Discord, for the showcase of the public home
 * page. Uses the bot's token (DISCORD_TOKEN): on the association's server (DISCORD_GUILD_ID)
 * the server nickname and server avatar win, otherwise the account's own.
 *
 * Photos are downloaded and stored like the ones set by hand, so visitors' browsers never
 * contact Discord; a photo is downloaded again only when the avatar changed.
 */

import {getDiscordCredentials} from './discordBotCredentials.js';

const API = 'https://discord.com/api/v10';
const CDN = 'https://cdn.discordapp.com';
export const DISCORD_ID = /^\d{15,22}$/;
const MAX_AVATAR_BYTES = 1024 * 1024;
const AVATAR_TYPES = new Set(['image/png', 'image/gif', 'image/webp', 'image/jpeg']);

export type DiscordUser = {id: string; username: string; global_name?: string | null; avatar?: string | null; banner?: string | null};
export type DiscordMember = {nick?: string | null; avatar?: string | null; banner?: string | null; user?: DiscordUser};

export type DiscordProfile = {
    displayName: string;
    avatarUrl: string;
    /** Identifies the avatar: unchanged hash, nothing to download. */
    avatarHash: string;
};

export class DiscordProfileError extends Error {
    constructor(readonly code: 'no_token' | 'not_found' | 'unavailable', message: string) {
        super(message);
    }
}

/** Server nickname, then display name, then user name. */
export function displayNameOf(user: DiscordUser, member?: DiscordMember | null): string {
    return (member?.nick || user.global_name || user.username).trim().slice(0, 191);
}

/** Server avatar, then account avatar, then Discord's default one. */
export function avatarOf(user: DiscordUser, guildId: string | null, member?: DiscordMember | null): {url: string; hash: string} {
    const ext = (hash: string) => (hash.startsWith('a_') ? 'gif' : 'png');
    if (member?.avatar && guildId) {
        return {url: `${CDN}/guilds/${guildId}/users/${user.id}/avatars/${member.avatar}.${ext(member.avatar)}?size=256`, hash: `guild:${member.avatar}`};
    }
    if (user.avatar) return {url: `${CDN}/avatars/${user.id}/${user.avatar}.${ext(user.avatar)}?size=256`, hash: `user:${user.avatar}`};
    const index = Number((BigInt(user.id) >> 22n) % 6n);
    return {url: `${CDN}/embed/avatars/${index}.png`, hash: `default:${index}`};
}

/** Server banner, then account banner; none if neither is set. */
export function bannerOf(user: DiscordUser, guildId: string | null, member?: DiscordMember | null): {url: string; hash: string} | null {
    const ext = (hash: string) => (hash.startsWith('a_') ? 'gif' : 'png');
    if (member?.banner && guildId) {
        return {url: `${CDN}/guilds/${guildId}/users/${user.id}/banners/${member.banner}.${ext(member.banner)}?size=600`, hash: `guild:${member.banner}`};
    }
    if (user.banner) return {url: `${CDN}/banners/${user.id}/${user.banner}.${ext(user.banner)}?size=600`, hash: `user:${user.banner}`};
    return null;
}

export interface DiscordDeps {
    token: string | undefined;
    guildId: string | null;
    fetch: typeof fetch;
    sleep: (ms: number) => Promise<void>;
}

/** The bot set up in Solar (Paramètres > Bot Discord), else DISCORD_TOKEN / DISCORD_GUILD_ID. */
export const defaultDiscordDeps = async (): Promise<DiscordDeps> => {
    const credentials = await getDiscordCredentials();
    return {
        token: credentials?.token,
        guildId: credentials?.guildId ?? null,
        fetch,
        sleep: (ms) => new Promise(r => setTimeout(r, ms)),
    };
};

/** GET on the Discord API; waits once when rate limited. Null on 404 (and the other `nullOn` statuses). */
async function discordGet<T>(deps: DiscordDeps, path: string, nullOn: readonly number[] = [404]): Promise<T | null> {
    for (let attempt = 0; attempt < 2; attempt++) {
        const res = await deps.fetch(`${API}${path}`, {
            headers: {Authorization: `Bot ${deps.token}`},
            signal: AbortSignal.timeout(10_000),
        });
        if (nullOn.includes(res.status)) return null;
        if (res.status === 429 && attempt === 0) {
            const body = await res.json().catch(() => ({})) as {retry_after?: number};
            await deps.sleep(Math.min(30, body.retry_after ?? 1) * 1000);
            continue;
        }
        if (!res.ok) throw new DiscordProfileError('unavailable', `Discord a répondu ${res.status}`);
        return await res.json() as T;
    }
    throw new DiscordProfileError('unavailable', 'Discord limite les requêtes, réessayez plus tard');
}

export async function fetchDiscordProfile(discordId: string, given?: DiscordDeps): Promise<DiscordProfile> {
    const deps = given ?? await defaultDiscordDeps();
    if (!deps.token) throw new DiscordProfileError('no_token', 'Le bot Discord n\'est pas configuré (Paramètres > Bot Discord)');
    if (!DISCORD_ID.test(discordId)) throw new DiscordProfileError('not_found', 'Identifiant Discord invalide');

    const member = await fetchGuildMember(discordId, deps);
    const user = member?.user ?? await discordGet<DiscordUser>(deps, `/users/${discordId}`);
    if (!user) throw new DiscordProfileError('not_found', 'Aucun compte Discord avec cet identifiant');

    const avatar = avatarOf(user, deps.guildId, member);
    return {displayName: displayNameOf(user, member), avatarUrl: avatar.url, avatarHash: avatar.hash};
}

/**
 * The account's profile on the association's server (nickname, avatar, banner), read with the
 * bot: null without a bot or a server, when they are not on it, or when the bot has no access to
 * the server any more (403). Other failures (Discord down, rate limited) are thrown: a sync then
 * keeps the profile, rather than switching to the account's own profile for once.
 */
export async function fetchGuildMember(discordId: string, deps: DiscordDeps): Promise<DiscordMember | null> {
    if (!deps.token || !deps.guildId || !DISCORD_ID.test(discordId)) return null;
    return discordGet<DiscordMember>(deps, `/guilds/${deps.guildId}/members/${discordId}`, [403, 404]);
}

export type DiscordFullProfile = DiscordProfile & {banner: {url: string; hash: string} | null};

/**
 * Pseudo, photo and banner: the server's (nickname, avatar, banner) first when `member` is given,
 * else the account's own (display name, then user name).
 */
export function fullProfileOf(user: DiscordUser, guildId: string | null, member?: DiscordMember | null): DiscordFullProfile {
    // Still images, small: a member's photo is sent with each of their messages, an animated
    // 256px GIF weighed up to a megabyte
    const still = (url: string, size: number) => url.replace(/\.(gif|png)\?size=\d+$/, `.webp?size=${size}`);
    const avatar = avatarOf(user, guildId, member);
    const banner = bannerOf(user, guildId, member);
    return {
        displayName: displayNameOf(user, member),
        avatarUrl: still(avatar.url, 128),
        avatarHash: avatar.hash,
        banner: banner ? {...banner, url: still(banner.url, 600)} : null,
    };
}

/**
 * A member's full Discord profile (pseudo, photo, banner), with the bot. The account's banner is
 * only on the account itself (GET /users), not in the server member: both are read. `member`: the
 * server member already read (null: not on the server), so Discord is asked once.
 */
export async function fetchDiscordFullProfile(discordId: string, given?: DiscordDeps, member?: DiscordMember | null): Promise<DiscordFullProfile> {
    const deps = given ?? await defaultDiscordDeps();
    if (!deps.token) throw new DiscordProfileError('no_token', "Le bot Discord n'est pas configuré (Paramètres > Bot Discord)");
    if (!DISCORD_ID.test(discordId)) throw new DiscordProfileError('not_found', 'Identifiant Discord invalide');

    const onServer = member === undefined ? await fetchGuildMember(discordId, deps) : member;
    const user = await discordGet<DiscordUser>(deps, `/users/${discordId}`);
    if (!user) throw new DiscordProfileError('not_found', 'Aucun compte Discord avec cet identifiant');
    return fullProfileOf(user, deps.guildId, onServer);
}

/** The avatar as a data URL, like photos set by hand. Only images from Discord's CDN, at most 1 MB (banners: 3 MB). */
export async function downloadAvatar(url: string, deps: Pick<DiscordDeps, 'fetch'> = {fetch}, maxBytes = MAX_AVATAR_BYTES): Promise<string> {
    if (!url.startsWith(`${CDN}/`)) throw new DiscordProfileError('unavailable', 'Adresse de photo inattendue');
    const res = await deps.fetch(url, {signal: AbortSignal.timeout(15_000)});
    const type = (res.headers.get('content-type') || '').split(';')[0].trim();
    if (!res.ok || !AVATAR_TYPES.has(type)) throw new DiscordProfileError('unavailable', 'Photo Discord indisponible');
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > maxBytes) throw new DiscordProfileError('unavailable', 'Photo Discord trop lourde');
    return `data:${type};base64,${bytes.toString('base64')}`;
}

export type SyncablePerson = {
    id: string;
    name: string;
    image: string | null;
    discordId: string | null;
    syncName: boolean;
    syncImage: boolean;
    discordAvatarHash: string | null;
};

export type PersonUpdate = {
    name?: string;
    image?: string;
    discordAvatarHash?: string;
    discordSyncedAt: Date;
    discordSyncError: string | null;
};

/**
 * What a resync changes: only the fields that follow Discord, the photo only when the avatar
 * changed (or `forceImage`). `nameTaken` tells whether another person already has that name
 * (names are unique): the name is then kept and the problem reported.
 */
export async function planPersonSync(
    person: SyncablePerson,
    profile: DiscordProfile,
    nameTaken: (name: string) => Promise<boolean>,
    download: (url: string) => Promise<string>,
    {forceImage = false, now = new Date()}: {forceImage?: boolean; now?: Date} = {},
): Promise<PersonUpdate> {
    const update: PersonUpdate = {discordSyncedAt: now, discordSyncError: null};
    if (person.syncName && profile.displayName && profile.displayName !== person.name) {
        if (await nameTaken(profile.displayName)) {
            update.discordSyncError = `Le nom « ${profile.displayName} » est déjà utilisé par une autre personne`;
        } else {
            update.name = profile.displayName;
        }
    }
    if (person.syncImage && (forceImage || !person.image || profile.avatarHash !== person.discordAvatarHash)) {
        update.image = await download(profile.avatarUrl);
        update.discordAvatarHash = profile.avatarHash;
    }
    return update;
}
