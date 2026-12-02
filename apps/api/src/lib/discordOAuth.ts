import {prisma} from '../prisma.js';
import {avatarOf, bannerOf, displayNameOf, DiscordProfileError, type DiscordUser} from './discordProfiles.js';

/**
 * A member's own Discord profile, read with the access their Discord sign-in gave Solar (the
 * "identify" permission, asked when they link Discord in Paramètres): display name, photo and
 * banner, without the association's bot. The access token lasts about a week; it is renewed with
 * the refresh token Discord gave with it, and the new pair is kept on the linked account.
 */

const API = 'https://discord.com/api/v10';

export type DiscordAccount = {
    id: string;
    accessToken: string | null;
    refreshToken: string | null;
    accessTokenExpiresAt: Date | null;
};

export interface OAuthDeps {
    fetch: typeof fetch;
    clientId: string | undefined;
    clientSecret: string | undefined;
    saveTokens: (accountId: string, tokens: {accessToken: string; refreshToken: string | null; accessTokenExpiresAt: Date}) => Promise<void>;
    now: () => number;
}

export const defaultOAuthDeps: OAuthDeps = {
    fetch,
    // Read when used: the .env may be loaded after this module
    get clientId() {
        return process.env.DISCORD_CLIENT_ID;
    },
    get clientSecret() {
        return process.env.DISCORD_CLIENT_SECRET;
    },
    saveTokens: async (accountId, tokens) => {
        await prisma.account.update({where: {id: accountId}, data: tokens});
    },
    now: () => Date.now(),
};

const RELINK = 'Reconnectez votre compte Discord (Paramètres > Comptes associés) pour reprendre la synchronisation';

/** A new access token from the refresh token; null if Discord refuses it (access withdrawn). */
async function refresh(account: DiscordAccount, deps: OAuthDeps): Promise<string | null> {
    if (!account.refreshToken || !deps.clientId || !deps.clientSecret) return null;
    const res = await deps.fetch(`${API}/oauth2/token`, {
        method: 'POST',
        headers: {'content-type': 'application/x-www-form-urlencoded'},
        body: new URLSearchParams({
            grant_type: 'refresh_token',
            refresh_token: account.refreshToken,
            client_id: deps.clientId,
            client_secret: deps.clientSecret,
        }),
        signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const body = await res.json() as {access_token?: string; refresh_token?: string; expires_in?: number};
    if (!body.access_token) return null;
    await deps.saveTokens(account.id, {
        accessToken: body.access_token,
        refreshToken: body.refresh_token ?? account.refreshToken,
        accessTokenExpiresAt: new Date(deps.now() + (body.expires_in ?? 604_800) * 1000),
    });
    return body.access_token;
}

async function me(token: string, deps: OAuthDeps): Promise<DiscordUser | 'unauthorized'> {
    const res = await deps.fetch(`${API}/users/@me`, {headers: {Authorization: `Bearer ${token}`}, signal: AbortSignal.timeout(10_000)});
    if (res.status === 401) return 'unauthorized';
    if (!res.ok) throw new DiscordProfileError('unavailable', `Discord a répondu ${res.status}`);
    return await res.json() as DiscordUser;
}

/** Whether a linked account can be read with its own access (a token, or a way to renew it). */
export const canReadWithSignIn = (account: DiscordAccount | null) => !!account && !!(account.accessToken || account.refreshToken);

/** The member's display name, photo and banner, as their Discord account shows them. */
export async function fetchProfileWithSignIn(account: DiscordAccount, deps: OAuthDeps = defaultOAuthDeps) {
    let token = account.accessToken;
    // About to expire, or already: renewed first
    if (!token || (account.accessTokenExpiresAt && account.accessTokenExpiresAt.getTime() < deps.now() + 60_000)) {
        token = await refresh(account, deps);
    }
    if (!token) throw new DiscordProfileError('not_found', RELINK);
    let user = await me(token, deps);
    if (user === 'unauthorized') {
        const renewed = await refresh(account, deps);
        if (!renewed) throw new DiscordProfileError('not_found', RELINK);
        user = await me(renewed, deps);
        if (user === 'unauthorized') throw new DiscordProfileError('not_found', RELINK);
    }
    // Still images, small: a member's photo is sent with each of their messages
    const still = (url: string, size: number) => url.replace(/\.(gif|png)\?size=\d+$/, `.webp?size=${size}`);
    const avatar = avatarOf(user, null, null);
    const banner = bannerOf(user, null, null);
    return {
        displayName: displayNameOf(user, null),
        avatarUrl: still(avatar.url, 128),
        avatarHash: avatar.hash,
        banner: banner ? {...banner, url: still(banner.url, 600)} : null,
    };
}
