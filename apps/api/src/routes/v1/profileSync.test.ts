import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fieldSyncUpdate, mayForceSync} from './profileSync.js';

test('resyncing a field turns its flag on and drops the image hash, so it is downloaded again', () => {
    assert.deepEqual(fieldSyncUpdate({name: true}), {discordSyncName: true});
    assert.deepEqual(fieldSyncUpdate({image: true}), {discordSyncImage: true, discordAvatarHash: null});
    assert.deepEqual(fieldSyncUpdate({banner: true}), {discordSyncBanner: true, discordBannerHash: null});
});

test('stopping a field keeps its value and hash', () => {
    assert.deepEqual(fieldSyncUpdate({banner: false, image: false}), {discordSyncBanner: false, discordSyncImage: false});
    assert.deepEqual(fieldSyncUpdate({}), {});
});

test('a forced sync at most once a minute per member', () => {
    const t = 1_000_000;
    assert.equal(mayForceSync('pst-a', t), true);
    assert.equal(mayForceSync('pst-a', t + 30_000), false);
    assert.equal(mayForceSync('pst-b', t + 30_000), true);
    assert.equal(mayForceSync('pst-a', t + 60_000), true);
});
