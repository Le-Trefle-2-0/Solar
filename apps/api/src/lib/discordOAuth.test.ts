import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canReadWithSignIn, fetchProfileWithSignIn, type OAuthDeps} from './discordOAuth.js';

const NOW = Date.parse('2026-12-02T12:00:00Z');
const user = {id: '123456789012345678', username: 'paul', global_name: 'Paul PR', avatar: 'a_anim', banner: 'bnr'};

function deps(responses: {me?: number[]; refresh?: boolean} = {}) {
    const calls: string[] = [];
    const saved: unknown[] = [];
    const meStatuses = [...(responses.me ?? [200])];
    const d: OAuthDeps = {
        clientId: 'id', clientSecret: 'secret', now: () => NOW,
        saveTokens: async (_id, tokens) => {
            saved.push(tokens);
        },
        fetch: (async (url: string, init?: RequestInit) => {
            calls.push(`${init?.method ?? 'GET'} ${url} ${(init?.headers as Record<string, string>)?.Authorization ?? ''}`.trim());
            if (url.endsWith('/oauth2/token')) {
                return responses.refresh === false
                    ? new Response('{}', {status: 400})
                    : Response.json({access_token: 'fresh', refresh_token: 'r2', expires_in: 604800});
            }
            const status = meStatuses.shift() ?? 200;
            return status === 200 ? Response.json(user) : new Response('', {status});
        }) as typeof fetch,
    };
    return {d, calls, saved};
}

const account = {id: 'acc', accessToken: 'old', refreshToken: 'r1', accessTokenExpiresAt: new Date(NOW + 3600_000)};

test('reads the display name, a small still photo and the banner with the sign-in token', async () => {
    const {d, calls} = deps();
    const profile = await fetchProfileWithSignIn(account, d);
    assert.equal(profile.displayName, 'Paul PR');
    assert.equal(profile.avatarUrl, `https://cdn.discordapp.com/avatars/${user.id}/a_anim.webp?size=128`);
    assert.equal(profile.banner?.url, `https://cdn.discordapp.com/banners/${user.id}/bnr.webp?size=600`);
    assert.deepEqual(calls, ['GET https://discord.com/api/v10/users/@me Bearer old']);
});

test('an expired or refused token is renewed once, and the new pair kept', async () => {
    const expired = deps();
    await fetchProfileWithSignIn({...account, accessTokenExpiresAt: new Date(NOW - 1)}, expired.d);
    assert.match(expired.calls[0], /^POST .*\/oauth2\/token$/);
    assert.match(expired.calls[1], /Bearer fresh$/);
    assert.equal((expired.saved[0] as {refreshToken: string}).refreshToken, 'r2');

    const refused = deps({me: [401, 200]});
    await fetchProfileWithSignIn(account, refused.d);
    assert.equal(refused.calls.length, 3);
});

test('access withdrawn on Discord: the member is asked to link again', async () => {
    const {d} = deps({me: [401], refresh: false});
    await assert.rejects(fetchProfileWithSignIn(account, d), /Reconnectez votre compte Discord/);
    assert.equal(canReadWithSignIn({...account, accessToken: null, refreshToken: null}), false);
    assert.equal(canReadWithSignIn(null), false);
});

test('the server profile (nickname, avatar, banner) wins over the account one, which fills the gaps', async () => {
    const {d} = deps();
    const guild = '223456789012345678';
    const onServer = await fetchProfileWithSignIn(account, d, {guildId: guild, member: {nick: 'Paul (Solar)', avatar: 'srv', banner: 'sbn'}});
    assert.equal(onServer.displayName, 'Paul (Solar)');
    assert.equal(onServer.avatarHash, 'guild:srv');
    assert.equal(onServer.avatarUrl, `https://cdn.discordapp.com/guilds/${guild}/users/${user.id}/avatars/srv.webp?size=128`);
    assert.equal(onServer.banner?.hash, 'guild:sbn');

    const nothingOwn = await fetchProfileWithSignIn(account, d, {guildId: guild, member: {nick: null, avatar: null}});
    assert.equal(nothingOwn.displayName, 'Paul PR');
    assert.equal(nothingOwn.avatarHash, 'user:a_anim');
    assert.equal(nothingOwn.banner?.hash, 'user:bnr');
});
