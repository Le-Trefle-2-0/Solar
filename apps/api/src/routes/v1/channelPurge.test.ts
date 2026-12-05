import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {purgeableKind, registerChannelPurgeRoutes} from './channelPurge.js';

/** Channel "t1" is an écoute, "perm" a permanence's, "other" neither. */
function make(permissions: string[], authedAs: string | null = 'm1') {
    const log = {deleted: [] as Array<[string, number]>, notified: [] as Array<{channelId: string; deleted: number; upTo: number}>};
    const app = Fastify();
    void registerChannelPurgeRoutes(app, {
        authenticate: async () => authedAs,
        getPermissions: async () => permissions,
        isTicket: async id => id === 't1',
        isPermanence: async id => id === 'perm',
        countMessages: async () => ({count: 42, lastId: 900}),
        deleteMessages: async (channelId, upTo) => {
            log.deleted.push([channelId, upTo]);
            return 42;
        },
        notify: async (_channelId, data) => {
            log.notified.push(data);
        },
    });
    return {app, log};
}

const allowed = ['messages.purge_channel'];

test('which channels may be emptied (#330): open ones only, never an écoute nor a direct message', async () => {
    const isTicket = async (id: string) => id === 't1';
    const isPermanence = async (id: string) => id === 'perm' || id === 't1';
    assert.equal(await purgeableKind('1', isTicket, isPermanence), 'public');
    assert.equal(await purgeableKind('benevoles', isTicket, isPermanence), 'volunteers');
    assert.equal(await purgeableKind('perm', isTicket, isPermanence), 'permanence');
    assert.equal(await purgeableKind('t1', isTicket, isPermanence), null);
    assert.equal(await purgeableKind('dm-a-b', isTicket, isPermanence), null);
    assert.equal(await purgeableKind('other', isTicket, isPermanence), null);
});

test('emptying a channel: 401 signed out, 403 without messages.purge_channel (messages.manage is not enough)', async () => {
    assert.equal((await make(allowed, null).app.inject('/v1/channel/1/purge')).statusCode, 401);
    const {app, log} = make(['messages.manage', 'tickets.read_all']);
    assert.equal((await app.inject('/v1/channel/1/purge')).statusCode, 403);
    assert.equal((await app.inject({method: 'POST', url: '/v1/channel/1/purge', payload: {upTo: 900}})).statusCode, 403);
    assert.equal(log.deleted.length, 0);
});

test('emptying a channel: admins hold it through admin.sudo', async () => {
    assert.equal((await make(['admin.sudo']).app.inject('/v1/channel/1/purge')).statusCode, 200);
});

test('emptying a channel: 403 for an écoute or a direct conversation, even with the permission', async () => {
    const {app, log} = make(allowed);
    for (const id of ['t1', 'dm-a-b', 'other']) {
        assert.equal((await app.inject(`/v1/channel/${id}/purge`)).statusCode, 403, id);
        assert.equal((await app.inject({method: 'POST', url: `/v1/channel/${id}/purge`, payload: {upTo: 1}})).statusCode, 403, id);
    }
    assert.equal(log.deleted.length, 0);
    assert.equal(log.notified.length, 0);
});

test('emptying a channel: the preview counts, the deletion stops at the preview and tells open clients', async () => {
    const {app, log} = make(allowed);
    const preview = await app.inject('/v1/channel/perm/purge');
    assert.equal(preview.statusCode, 200);
    assert.deepEqual(preview.json(), {success: true, kind: 'permanence', count: 42, upTo: 900});

    assert.equal((await app.inject({method: 'POST', url: '/v1/channel/perm/purge', payload: {}})).statusCode, 400);
    const res = await app.inject({method: 'POST', url: '/v1/channel/perm/purge', payload: {upTo: 900}});
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().deleted, 42);
    assert.deepEqual(log.deleted, [['perm', 900]]);
    assert.deepEqual(log.notified, [{channelId: 'perm', deleted: 42, upTo: 900}]);
});
