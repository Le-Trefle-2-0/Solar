import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {registerReceptionRoutes, type ReceptionDeps} from './reception.js';
import {computePermanenceStatus} from '../../lib/permanenceStatus.js';

const at = (h: number) => new Date(Date.UTC(2026, 10, 30, h));
const evening = {id: 'ev1', title: 'Soir', start: at(20), end: at(23)};

test('reception paused: the running permanence takes no new écoute; another permanence is not paused', () => {
    assert.deepEqual(computePermanenceStatus([evening], at(21), 'ev1'), {open: false, nextOpening: null, paused: true});
    assert.equal(computePermanenceStatus([evening], at(21), 'other').open, true);
    assert.equal(computePermanenceStatus([evening], at(21), null).open, true);
});

function build(perms: string[], running: typeof evening | null = evening) {
    let paused: string | null = null;
    const notified: unknown[] = [];
    const deps: ReceptionDeps = {
        authenticate: async () => 'u1',
        getPermissions: async () => perms,
        running: async () => running,
        pausedId: async () => paused,
        setPaused: async (id) => void (paused = id),
        notify: async (d) => void notified.push(d),
    };
    const app = Fastify();
    registerReceptionRoutes(app, deps);
    return {app, notified, paused: () => paused};
}

test('pausing needs permanence.close, resuming permanence.open', async () => {
    const closer = build(['permanence.close']);
    assert.equal((await closer.app.inject({method: 'POST', url: '/v1/permanence/reception', payload: {paused: true}})).statusCode, 200);
    assert.equal(closer.paused(), 'ev1');
    assert.equal(closer.notified.length, 1);
    assert.equal((await closer.app.inject({method: 'POST', url: '/v1/permanence/reception', payload: {paused: false}})).statusCode, 403);
    assert.equal(closer.paused(), 'ev1');

    const nobody = build([]);
    assert.equal((await nobody.app.inject({method: 'POST', url: '/v1/permanence/reception', payload: {paused: true}})).statusCode, 403);
    const state = (await nobody.app.inject('/v1/permanence/reception')).json();
    assert.deepEqual(state, {permanence: {id: 'ev1', title: 'Soir', end: evening.end.toISOString()}, paused: false, canPause: false, canResume: false});
});

test('no permanence running: nothing to pause', async () => {
    const {app} = build(['permanence.close'], null);
    assert.equal((await app.inject({method: 'POST', url: '/v1/permanence/reception', payload: {paused: true}})).statusCode, 409);
});
