import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {registerEventsRoutes} from './events.js';

async function build(permissions: string[], authedAs: string | null = 'user1') {
    const app = Fastify();
    await registerEventsRoutes(app, {
        authenticate: async () => authedAs,
        getActor: async (id) => ({id, roles: ['Bénévole Écoutant'], permissions}),
    });
    return app;
}

const slots = [{role: 'Bénévole Écoutant', goalCount: 3, part: 'first'}];
const event = {title: 'Permanence', start: '2026-12-03T19:00:00Z', end: '2026-12-03T22:00:00Z', roleSlots: slots};

test('editing a permanence: 401 signed out, 403 without permanence.open (#221)', async () => {
    const put = (app: Awaited<ReturnType<typeof build>>) =>
        app.inject({method: 'PUT', url: '/v1/events/e1', payload: {start: '2026-12-03T18:00:00Z'}});
    assert.equal((await put(await build([], null))).statusCode, 401);
    assert.equal((await put(await build(['permanence.register', 'permanence.close']))).statusCode, 403);
});

test('creating a permanence: 403 without permanence.open, 400 when it ends before it starts', async () => {
    const post = async (perms: string[], payload: object) =>
        (await (await build(perms)).inject({method: 'POST', url: '/v1/events', payload})).statusCode;
    assert.equal(await post(['permanence.register'], event), 403);
    assert.equal(await post(['permanence.open'], {...event, end: '2026-12-03T18:00:00Z'}), 400);
    assert.equal(await post(['permanence.open'], {...event, roleSlots: []}), 400);
});

test('deleting a permanence: 403 without permanence.close', async () => {
    const res = await (await build(['permanence.open'])).inject({method: 'DELETE', url: '/v1/events/e1'});
    assert.equal(res.statusCode, 403);
});

test('registration routes: 401 signed out, 400 on malformed bodies', async () => {
    const signedOut = await build([], null);
    for (const url of ['/v1/events/e1/register', '/v1/events/e1/unregister', '/v1/events/registrations/r1/status']) {
        assert.equal((await signedOut.inject({method: 'POST', url, payload: {}})).statusCode, 401);
    }
    const app = await build(['permanence.register']);
    assert.equal((await app.inject({method: 'POST', url: '/v1/events/e1/register', payload: {part: 'third'}})).statusCode, 400);
    assert.equal((await app.inject({method: 'POST', url: '/v1/events/registrations/r1/status', payload: {status: 'deleted'}})).statusCode, 400);
});

test('my registrations: 401 signed out, only mine and not-ended permanences', async () => {
    const asked: Array<{userId: string; notEndedAt: Date}> = [];
    const make = (authedAs: string | null) => {
        const app = Fastify();
        void registerEventsRoutes(app, {
            authenticate: async () => authedAs,
            getActor: async (id) => ({id, roles: ['Bénévole Écoutant'], permissions: []}),
            myRegistrations: async (userId, notEndedAt) => {
                asked.push({userId, notEndedAt});
                return [{id: 'r1', eventId: 'e1', roleSlotId: 's1', status: 'confirmed', withdrawalRequested: false}];
            },
        });
        return app;
    };
    assert.equal((await make(null).inject('/v1/events/registrations/mine')).statusCode, 401);
    const before = Date.now();
    const res = await make('user1').inject('/v1/events/registrations/mine');
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json().registrations, [{id: 'r1', eventId: 'e1', roleSlotId: 's1', status: 'confirmed', withdrawalRequested: false}]);
    assert.equal(asked[0].userId, 'user1');
    assert.ok(asked[0].notEndedAt.getTime() >= before);
});

test('planning requests: 401 signed out, only what this person may handle', async () => {
    const make = (authedAs: string | null) => {
        const app = Fastify();
        void registerEventsRoutes(app, {
            authenticate: async () => authedAs,
            getActor: async (id) => ({id, roles: [], permissions: ['permanence.register_other_all']}),
            planningRequests: async (actor) => (actor.permissions.length ? [{
                registrationId: 'r1', kind: 'join', requestedAt: new Date('2026-12-01T10:00:00Z'),
                user: {id: 'u2', name: 'Camille', image: null},
                event: {id: 'e1', title: 'Permanence', start: new Date('2026-12-03T19:00:00Z'), end: new Date('2026-12-03T22:00:00Z')},
                slot: {id: 's1', role: 'Bénévole Écoutant', part: 'first', goalCount: 3, registrationsCount: 1},
            }] : []),
        });
        return app;
    };
    assert.equal((await make(null).inject({method: 'GET', url: '/v1/events/requests'})).statusCode, 401);
    const res = await make('m1').inject({method: 'GET', url: '/v1/events/requests'});
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().requests[0].registrationId, 'r1');
});

test('answering a withdrawal: 401 signed out, 400 on an unknown decision', async () => {
    assert.equal((await (await build([], null)).inject({
        method: 'POST', url: '/v1/events/registrations/r1/withdrawal', payload: {decision: 'approve'},
    })).statusCode, 401);
    assert.equal((await (await build(['permanence.unregister_other_all'])).inject({
        method: 'POST', url: '/v1/events/registrations/r1/withdrawal', payload: {decision: 'maybe'},
    })).statusCode, 400);
});

/** Records what reached the planning changes, answering as told. */
function planningApp(permissions: string[], answers: Partial<import('./events.js').PlanningChanges> = {}, authedAs: string | null = 'm1') {
    const calls: Array<{op: string; args: unknown[]}> = [];
    const record = <T>(op: string, value: T) => async (...args: unknown[]) => {
        calls.push({op, args});
        return value;
    };
    const app = Fastify();
    void registerEventsRoutes(app, {
        authenticate: async () => authedAs,
        getActor: async (id) => ({id, roles: [], permissions}),
        planning: {
            cancel: answers.cancel ?? record('cancel', {id: 'e1', cancelledAt: new Date()}),
            restore: answers.restore ?? record('restore', {id: 'e1', cancelledAt: null}),
            deleteOne: answers.deleteOne ?? record('deleteOne', true),
            previewPeriod: answers.previewPeriod ?? record('previewPeriod', {count: 4, volunteers: 3}),
            deletePeriod: answers.deletePeriod ?? record('deletePeriod', {count: 4}),
        },
    });
    return {app, calls};
}

const period = {from: '2026-12-21T00:00:00Z', to: '2027-01-04T00:00:00Z'};

test('cancelling a permanence (#329): permanence.close, an optional reason of 500 characters at most', async () => {
    const post = async (perms: string[], payload: object, authedAs: string | null = 'm1') => {
        const {app, calls} = planningApp(perms, {}, authedAs);
        const res = await app.inject({method: 'POST', url: '/v1/events/e1/cancel', payload});
        return {status: res.statusCode, calls};
    };
    assert.equal((await post(['permanence.close'], {}, null)).status, 401);
    assert.equal((await post(['permanence.open', 'permanence.register'], {})).status, 403);
    assert.equal((await post(['permanence.close'], {reason: 'x'.repeat(501)})).status, 400);

    const withReason = await post(['permanence.close'], {reason: 'Pas assez de bénévoles'});
    assert.equal(withReason.status, 200);
    assert.deepEqual(withReason.calls, [{op: 'cancel', args: ['e1', 'Pas assez de bénévoles']}]);
    const without = await post(['permanence.close'], {});
    assert.deepEqual(without.calls, [{op: 'cancel', args: ['e1', null]}]);
});

test('cancelling or restoring: 404 for an unknown permanence, 400 with the reason it cannot be done', async () => {
    const missing = planningApp(['permanence.close'], {cancel: async () => null, restore: async () => null}).app;
    assert.equal((await missing.inject({method: 'POST', url: '/v1/events/nope/cancel', payload: {}})).statusCode, 404);
    assert.equal((await missing.inject({method: 'POST', url: '/v1/events/nope/restore'})).statusCode, 404);

    const already = planningApp(['permanence.close'], {cancel: async () => { throw new Error('Cette permanence est déjà annulée.'); }}).app;
    const res = await already.inject({method: 'POST', url: '/v1/events/e1/cancel', payload: {}});
    assert.equal(res.statusCode, 400);
    assert.equal(res.json().message, 'Cette permanence est déjà annulée.');

    const {app, calls} = planningApp(['admin.sudo']);
    assert.equal((await app.inject({method: 'POST', url: '/v1/events/e1/restore'})).statusCode, 200);
    assert.deepEqual(calls, [{op: 'restore', args: ['e1']}]);
});

test('deleting a period (#328): preview and delete need permanence.close', async () => {
    const {app, calls} = planningApp(['permanence.open']);
    assert.equal((await app.inject({method: 'GET', url: `/v1/events/period?from=${period.from}&to=${period.to}`})).statusCode, 403);
    assert.equal((await app.inject({method: 'POST', url: '/v1/events/period/delete', payload: {...period, expected: 4}})).statusCode, 403);
    assert.equal(calls.length, 0);
});

test('deleting a period: the preview says how many permanences and volunteers', async () => {
    const {app, calls} = planningApp(['permanence.close']);
    const res = await app.inject({method: 'GET', url: `/v1/events/period?from=${period.from}&to=${period.to}`});
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), {success: true, count: 4, volunteers: 3});
    assert.equal((calls[0].args[0] as Date).toISOString(), '2026-12-21T00:00:00.000Z');
});

test('deleting a period: 400 when it ends before it starts or spans more than a year', async () => {
    const {app, calls} = planningApp(['permanence.close']);
    const get = (from: string, to: string) => app.inject({method: 'GET', url: `/v1/events/period?from=${from}&to=${to}`});
    assert.equal((await get(period.to, period.from)).statusCode, 400);
    assert.equal((await get('2026-01-01T00:00:00Z', '2027-06-01T00:00:00Z')).statusCode, 400);
    assert.equal((await get('nonsense', period.to)).statusCode, 400);
    assert.equal(calls.length, 0);
});

test('deleting a period: only with the confirmed count, 409 when the planning changed since', async () => {
    const {app, calls} = planningApp(['permanence.close']);
    assert.equal((await app.inject({method: 'POST', url: '/v1/events/period/delete', payload: period})).statusCode, 400);
    assert.equal((await app.inject({method: 'POST', url: '/v1/events/period/delete', payload: {...period, expected: 0}})).statusCode, 400);
    const ok = await app.inject({method: 'POST', url: '/v1/events/period/delete', payload: {...period, expected: 4}});
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().deleted, 4);
    assert.equal(calls.at(-1)?.args[2], 4);

    const changed = planningApp(['permanence.close'], {deletePeriod: async () => null}).app;
    const res = await changed.inject({method: 'POST', url: '/v1/events/period/delete', payload: {...period, expected: 4}});
    assert.equal(res.statusCode, 409);
});

test('deleting one permanence goes through the same notice to its volunteers', async () => {
    const {app, calls} = planningApp(['permanence.close']);
    assert.equal((await app.inject({method: 'DELETE', url: '/v1/events/e1'})).statusCode, 200);
    assert.deepEqual(calls, [{op: 'deleteOne', args: ['e1']}]);
    const missing = planningApp(['permanence.close'], {deleteOne: async () => false}).app;
    assert.equal((await missing.inject({method: 'DELETE', url: '/v1/events/e1'})).statusCode, 404);
});
