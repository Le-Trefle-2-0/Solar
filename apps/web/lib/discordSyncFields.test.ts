import test from 'node:test';
import assert from 'node:assert/strict';
import {fieldsStoppedBy, type SyncedUser} from './discordSyncFields';

const synced: SyncedUser = {
    discordSync: true, discordSyncName: true, discordSyncImage: true,
    displayUsername: 'Paul', username: 'paul', image: 'data:image/png;base64,AAA',
};

test('a custom pseudo stops the pseudo only; the photo keeps following Discord', () => {
    assert.deepEqual(fieldsStoppedBy(synced, {name: 'Paul R', displayUsername: 'Polo'}), {discordSyncName: false});
    assert.deepEqual(fieldsStoppedBy(synced, {username: 'polo'}), {discordSyncName: false});
});

test('a new photo stops the photo only', () => {
    assert.deepEqual(fieldsStoppedBy(synced, {image: 'data:image/png;base64,BBB'}), {discordSyncImage: false});
    assert.deepEqual(fieldsStoppedBy(synced, {image: null}), {discordSyncImage: false});
});

test('nothing stops: same values, other fields, sync off or field already set by hand', () => {
    assert.deepEqual(fieldsStoppedBy(synced, {name: 'Paul R', displayUsername: 'Paul', image: synced.image}), {});
    assert.deepEqual(fieldsStoppedBy({...synced, discordSync: false}, {displayUsername: 'Polo'}), {});
    assert.deepEqual(fieldsStoppedBy({...synced, discordSyncName: false}, {displayUsername: 'Polo'}), {});
    assert.deepEqual(fieldsStoppedBy(null, {displayUsername: 'Polo'}), {});
});
