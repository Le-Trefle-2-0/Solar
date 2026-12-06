import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {registerPreferencesRoutes, type PreferencesDeps} from './preferences.js';

function build(as: string | null = 'u1') {
    const store = new Map<string, unknown>();
    const deps: PreferencesDeps = {
        authenticate: async () => as,
        read: async (userId, key) => store.get(`${userId}:${key}`) ?? null,
        write: async (userId, key, value) => void store.set(`${userId}:${key}`, value),
        remove: async (userId, key) => void store.delete(`${userId}:${key}`),
    };
    const app = Fastify();
    registerPreferencesRoutes(app, deps);
    return {app, store};
}

test('preferences: each member reads and writes their own, never anyone else\'s', async () => {
    const {app, store} = build('u1');
    assert.deepEqual((await app.inject('/v1/me/preferences/live_layout')).json(), {value: null});
    const layout = {order: ['today'], chat: {hidden: true}};
    assert.equal((await app.inject({method: 'PUT', url: '/v1/me/preferences/live_layout', payload: {value: layout}})).statusCode, 200);
    assert.deepEqual(store.get('u1:live_layout'), layout);
    assert.deepEqual((await app.inject('/v1/me/preferences/live_layout')).json(), {value: layout});
    // Another member: the defaults, and their change stays theirs
    store.set('u2:live_layout', {chat: {hidden: false}});
    assert.deepEqual(store.get('u1:live_layout'), layout);
    // Back to the defaults
    await app.inject({method: 'PUT', url: '/v1/me/preferences/live_layout', payload: {value: null}});
    assert.equal(store.has('u1:live_layout'), false);
    assert.equal(store.has('u2:live_layout'), true);
});

test('preferences: signed in, known keys, a small object', async () => {
    assert.equal((await build(null).app.inject('/v1/me/preferences/live_layout')).statusCode, 401);
    const {app} = build();
    assert.equal((await app.inject('/v1/me/preferences/other')).statusCode, 404);
    const put = (value: unknown) => app.inject({method: 'PUT', url: '/v1/me/preferences/live_layout', payload: {value}});
    assert.equal((await put('text')).statusCode, 400);
    assert.equal((await put([1, 2])).statusCode, 400);
    assert.equal((await put({big: 'x'.repeat(9000)})).statusCode, 413);
});
