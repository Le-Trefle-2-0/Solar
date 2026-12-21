import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {registerReceptionRoutes, type ReceptionDeps} from './reception.js';
import {computePermanenceStatus, isValidReceptionCutoff, parseReceptionCutoff} from '../../lib/permanenceStatus.js';

const at = (h: number) => new Date(Date.UTC(2026, 10, 30, h));
const evening = {id: 'ev1', title: 'Soir', start: at(20), end: at(23)};

test('reception paused: the running permanence takes no new écoute; another permanence is not paused', () => {
    assert.deepEqual(computePermanenceStatus([evening], at(21), 'ev1'), {open: false, nextOpening: null, paused: true});
    assert.equal(computePermanenceStatus([evening], at(21), 'other').open, true);
    assert.equal(computePermanenceStatus([evening], at(21), null).open, true);
});

type Closed = {id: string; title: string; end: Date; plannedEnd: Date};

function build(perms: string[], running: typeof evening | null = evening, manager = false, closedEarly: Closed | null = null) {
    let paused: string | null = null;
    const notified: unknown[] = [];
    const closed: string[] = [];
    const reopened: string[] = [];
    const deps: ReceptionDeps = {
        authenticate: async () => 'u1',
        getPermissions: async () => perms,
        running: async () => running,
        pausedId: async () => paused,
        cutoffMinutes: async () => 0,
        setPaused: async (id) => void (paused = id),
        isActiveManager: async () => manager,
        closeEarly: async (id) => void closed.push(id),
        closedEarly: async () => closedEarly,
        reopen: async (id) => void reopened.push(id),
        notify: async (event, d) => void notified.push({event, ...(d as object)}),
    };
    const app = Fastify();
    registerReceptionRoutes(app, deps);
    return {app, notified, closed, reopened, paused: () => paused};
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
    assert.deepEqual(state, {permanence: {id: 'ev1', title: 'Soir', end: evening.end.toISOString()}, paused: false, cutoffAt: null, cutOff: false, canPause: false, canResume: false, canClose: false, closed: null, canReopen: false});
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

test('new écoutes stop a set time before the end: 15 minutes before 23:00 is 22:45', () => {
    const sec = (h: number, m: number, s = 0) => new Date(Date.UTC(2026, 10, 30, h, m, s));
    const next = {id: 'ev2', start: new Date(Date.UTC(2026, 11, 1, 20)), end: new Date(Date.UTC(2026, 11, 1, 23))};
    // Open until then, closing at the cutoff (the website and the bot move at that time)
    assert.deepEqual(computePermanenceStatus([evening, next], sec(22, 44, 59), null, 15), {open: true, closesAt: sec(22, 45).toISOString()});
    const cut = computePermanenceStatus([evening, next], sec(22, 45), null, 15);
    assert.deepEqual(cut, {
        open: false, nextOpening: {start: next.start.toISOString(), end: next.end.toISOString()},
        cutOff: {at: sec(22, 45).toISOString(), end: evening.end.toISOString()},
    });
    assert.equal(computePermanenceStatus([evening, next], sec(22, 59, 59), null, 15).open, false);
    // At the end: closed as usual, no notice
    assert.equal((computePermanenceStatus([evening, next], sec(23, 0), null, 15) as {cutOff?: unknown}).cutOff, undefined);
    // 0: until the end, as before
    assert.equal(computePermanenceStatus([evening], sec(22, 59, 59), null, 0).open, true);
    // A pause in the last minutes: the last minutes win (the pause ends with them)
    assert.ok((computePermanenceStatus([evening], sec(22, 50), 'ev1', 15) as {cutOff?: unknown}).cutOff);
});

test('cutoff setting: 15 by default, 0 to 120 minutes', () => {
    assert.equal(parseReceptionCutoff(undefined), 15);
    assert.equal(parseReceptionCutoff(''), 15);
    assert.equal(parseReceptionCutoff('0'), 0);
    assert.equal(parseReceptionCutoff('30'), 30);
    assert.equal(parseReceptionCutoff('abc'), 15);
    assert.equal(parseReceptionCutoff('500'), 15);
    assert.equal(isValidReceptionCutoff('0'), true);
    assert.equal(isValidReceptionCutoff('120'), true);
    assert.equal(isValidReceptionCutoff('121'), false);
    assert.equal(isValidReceptionCutoff('-5'), false);
    assert.equal(isValidReceptionCutoff('1.5'), false);
});

test('the board is told when new écoutes stop, and whether that time has come', async () => {
    const soon = {id: 'ev1', title: 'Soir', start: new Date(Date.now() - 3600e3), end: new Date(Date.now() + 10 * 60e3)};
    const {app} = build(['permanence.close'], soon);
    const state = (await app.inject('/v1/permanence/reception')).json();
    assert.equal(state.cutoffAt, null);
    const later = buildWithCutoff(15, soon);
    const cut = (await later.inject('/v1/permanence/reception')).json();
    assert.equal(cut.cutoffAt, new Date(soon.end.getTime() - 15 * 60e3).toISOString());
    assert.equal(cut.cutOff, true);
    const early = (await buildWithCutoff(5, soon).inject('/v1/permanence/reception')).json();
    assert.equal(early.cutOff, false);
});

function buildWithCutoff(minutes: number, running: typeof evening) {
    const app = Fastify();
    registerReceptionRoutes(app, {
        authenticate: async () => 'u1', getPermissions: async () => [], running: async () => running,
        pausedId: async () => null, cutoffMinutes: async () => minutes, setPaused: async () => undefined,
        isActiveManager: async () => true, closeEarly: async () => undefined, notify: async () => undefined,
    });
    return app;
}

test('reopening a permanence closed early: permanence.open or the active manager, until its planned end', async () => {
    const early: Closed = {id: 'ev1', title: 'Soir', end: at(21), plannedEnd: at(23)};
    const reopen = (b: ReturnType<typeof build>, payload: object = {eventId: 'ev1'}) =>
        b.app.inject({method: 'POST', url: '/v1/permanence/reopen', payload});

    const state = (await build(['permanence.open'], null, false, early).app.inject('/v1/permanence/reception')).json();
    assert.deepEqual(state.closed, {id: 'ev1', title: 'Soir', closedAt: at(21).toISOString(), plannedEnd: at(23).toISOString()});
    assert.equal(state.canReopen, true);

    const closer = build(['permanence.close'], null, false, early);
    assert.equal((await reopen(closer)).statusCode, 403);
    assert.deepEqual(closer.reopened, []);

    const opener = build(['permanence.open'], null, false, early);
    assert.equal((await reopen(opener, {})).statusCode, 400);
    assert.equal((await reopen(opener, {eventId: 'ev0'})).statusCode, 409);
    assert.equal((await reopen(opener)).statusCode, 200);
    assert.deepEqual(opener.reopened, ['ev1']);
    assert.deepEqual(opener.notified.map(n => (n as {event: string}).event), ['receptionUpdate', 'presenceUpdate']);

    const manager = build([], null, true, early);
    assert.equal((await reopen(manager)).statusCode, 200);

    // Nothing closed early (or its planned end has come): nothing to reopen
    assert.equal((await reopen(build(['permanence.open'], null))).statusCode, 409);
    // Another permanence running: the one closed early stays so
    const other = build(['permanence.open'], evening, false, {...early, id: 'ev0'});
    assert.equal((await other.app.inject('/v1/permanence/reception')).json().closed, null);
    assert.equal((await reopen(other, {eventId: 'ev0'})).statusCode, 409);
});
