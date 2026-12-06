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

function build(perms: string[], running: typeof evening | null = evening, manager = false) {
    let paused: string | null = null;
    const notified: unknown[] = [];
    const closed: string[] = [];
    const deps: ReceptionDeps = {
        authenticate: async () => 'u1',
        getPermissions: async () => perms,
        running: async () => running,
        pausedId: async () => paused,
        setPaused: async (id) => void (paused = id),
        isActiveManager: async () => manager,
        closeEarly: async (id) => void closed.push(id),
        notify: async (event, d) => void notified.push({event, ...(d as object)}),
    };
    const app = Fastify();
    registerReceptionRoutes(app, deps);
    return {app, notified, closed, paused: () => paused};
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
    assert.deepEqual(state, {permanence: {id: 'ev1', title: 'Soir', end: evening.end.toISOString()}, paused: false, canPause: false, canResume: false, canClose: false});
});

test('no permanence running: nothing to pause', async () => {
    const {app} = build(['permanence.close'], null);
    assert.equal((await app.inject({method: 'POST', url: '/v1/permanence/reception', payload: {paused: true}})).statusCode, 409);
});

test('the active manager pauses and resumes from the dashboard, without the permissions', async () => {
    const manager = build([], evening, true);
    const state = (await manager.app.inject('/v1/permanence/reception')).json();
    assert.deepEqual([state.canPause, state.canResume, state.canClose], [true, true, true]);
    assert.equal((await manager.app.inject({method: 'POST', url: '/v1/permanence/reception', payload: {paused: true}})).statusCode, 200);
    assert.equal(manager.paused(), 'ev1');
    assert.equal((await manager.app.inject({method: 'POST', url: '/v1/permanence/reception', payload: {paused: false}})).statusCode, 200);
    assert.equal(manager.paused(), null);
    assert.deepEqual(manager.notified, [
        {event: 'receptionUpdate', paused: true, eventId: 'ev1'},
        {event: 'receptionUpdate', paused: false, eventId: 'ev1'},
    ]);
});

test('closing before the planned end: permanence.close or the active manager, the permanence shown only', async () => {
    const close = (b: ReturnType<typeof build>, payload: object = {eventId: 'ev1'}) =>
        b.app.inject({method: 'POST', url: '/v1/permanence/close', payload});

    const listener = build(['permanence.open', 'permanence.register']);
    assert.equal((await close(listener)).statusCode, 403);
    assert.deepEqual(listener.closed, []);

    const closer = build(['permanence.close']);
    assert.equal((await close(closer, {})).statusCode, 400);
    // Another permanence took over since the dashboard was shown
    assert.equal((await close(closer, {eventId: 'ev0'})).statusCode, 409);
    assert.deepEqual(closer.closed, []);
    assert.equal((await close(closer)).statusCode, 200);
    assert.deepEqual(closer.closed, ['ev1']);
    assert.deepEqual(closer.notified.map(n => (n as {event: string}).event), ['receptionUpdate', 'presenceUpdate']);

    // A pause ends with the permanence
    const manager = build([], evening, true);
    await manager.app.inject({method: 'POST', url: '/v1/permanence/reception', payload: {paused: true}});
    assert.equal((await close(manager)).statusCode, 200);
    assert.equal(manager.paused(), null);

    assert.equal((await close(build(['permanence.close'], null))).statusCode, 409);
});

test('closed early: no new écoute until the next permanence, said so until the planned end', () => {
    const closedAt = at(21);
    const early = {...evening, end: closedAt, plannedEnd: evening.end};
    const tomorrow = {id: 'ev2', start: new Date(Date.UTC(2026, 11, 1, 20)), end: new Date(Date.UTC(2026, 11, 1, 23))};
    const status = computePermanenceStatus([early, tomorrow], new Date(Date.UTC(2026, 10, 30, 21, 30)));
    assert.deepEqual(status, {open: false, nextOpening: {start: tomorrow.start.toISOString(), end: tomorrow.end.toISOString()}, closedEarly: true});
    // Past the planned end: closed as usual
    assert.deepEqual(computePermanenceStatus([early, tomorrow], at(23)), {open: false, nextOpening: {start: tomorrow.start.toISOString(), end: tomorrow.end.toISOString()}});
});
