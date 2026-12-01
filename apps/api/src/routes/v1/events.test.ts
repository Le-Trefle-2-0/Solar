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
