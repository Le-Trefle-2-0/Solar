import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planProfileSync, type SyncedProfile} from './userDiscordSync.js';
import {bannerOf} from './discordProfiles.js';

const now = new Date('2026-12-02T12:00:00Z');
const current: SyncedProfile = {
    discordSyncName: true, discordSyncImage: true, discordSyncBanner: true,
    displayUsername: 'Paul', image: 'data:old', banner: 'data:oldbanner',
    discordAvatarHash: 'user:a1', discordBannerHash: 'user:b1',
};
const profile = {
    displayName: 'Paul PR', avatarUrl: 'https://cdn.discordapp.com/avatars/1/a1.png', avatarHash: 'user:a1',
    banner: {url: 'https://cdn.discordapp.com/banners/1/b1.png?size=600', hash: 'user:b1'},
};
const downloads: string[] = [];
const download = async (url: string) => {
    downloads.push(url);
    return `data:${url}`;
};

test('only what changed on Discord is downloaded again', async () => {
    downloads.length = 0;
    const update = await planProfileSync(current, profile, download, {now});
    assert.deepEqual(update, {discordSyncedAt: now, discordSyncError: null, displayUsername: 'Paul PR'});
    assert.equal(downloads.length, 0);

    const changed = await planProfileSync(current, {...profile, avatarHash: 'user:a2', banner: {...profile.banner, hash: 'user:b2'}}, download, {now});
    assert.equal(changed.image, `data:${profile.avatarUrl}`);
    assert.equal(changed.discordBannerHash, 'user:b2');
    assert.equal(downloads.length, 2);
});

test('a banner removed on Discord is removed in Solar; forcing downloads everything', async () => {
    const removed = await planProfileSync(current, {...profile, banner: null}, download, {now});
    assert.equal(removed.banner, null);
    assert.equal(removed.discordBannerHash, null);

    downloads.length = 0;
    await planProfileSync(current, profile, download, {now, force: true});
    assert.equal(downloads.length, 2);
});

test('a field set by hand is left alone, the others still follow Discord', async () => {
    downloads.length = 0;
    const changed = {...profile, avatarHash: 'user:a2', banner: {...profile.banner, hash: 'user:b2'}};
    const ownPseudo = await planProfileSync({...current, discordSyncName: false}, changed, download, {now});
    assert.equal(ownPseudo.displayUsername, undefined);
    assert.equal(ownPseudo.image, `data:${profile.avatarUrl}`);

    const ownPhoto = await planProfileSync({...current, discordSyncImage: false}, changed, download, {now, force: true});
    assert.equal(ownPhoto.displayUsername, 'Paul PR');
    assert.equal(ownPhoto.image, undefined);
    assert.equal(ownPhoto.discordAvatarHash, undefined);

    const keptBanner = await planProfileSync({...current, discordSyncBanner: false}, {...profile, banner: null}, download, {now});
    assert.equal('banner' in keptBanner, false);
    assert.equal('discordBannerHash' in keptBanner, false);
});

test('a resynced photo (its hash dropped) is downloaded again even if Discord kept it', async () => {
    downloads.length = 0;
    const update = await planProfileSync({...current, discordAvatarHash: null}, profile, download, {now});
    assert.equal(update.image, `data:${profile.avatarUrl}`);
    assert.equal(update.discordAvatarHash, 'user:a1');
    assert.equal(downloads.length, 1);
});

test('banner: the server one first, then the account one, else none', () => {
    const user = {id: '123456789012345678', username: 'p', banner: 'abc'};
    assert.equal(bannerOf(user, 'g1', {banner: 'a_srv'})?.hash, 'guild:a_srv');
    assert.match(bannerOf(user, 'g1', {banner: 'a_srv'})!.url, /\/guilds\/g1\/users\/123456789012345678\/banners\/a_srv\.gif/);
    assert.equal(bannerOf(user, 'g1', null)?.hash, 'user:abc');
    assert.equal(bannerOf({...user, banner: null}, null, null), null);
});
