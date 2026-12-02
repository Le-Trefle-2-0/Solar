import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {registerPresenceRoutes, type OpenTicket, type PresenceDeps} from './presence.js';
import {assignRefusal, pickCurrentPermanence} from '../../lib/presence.js';

const at = (h: number, m = 0) => new Date(Date.UTC(2026, 10, 27, h, m));
const evening = {id: 'ev1', title: 'Permanence du soir', start: at(20), end: at(23), channelID: 'perm1'};

test('current permanence: the running one, or the one starting within 30 minutes', () => {
    const late = {...evening, id: 'ev2', start: at(22), end: at(23, 30)};
    assert.equal(pickCurrentPermanence([evening], at(21))?.id, 'ev1');
    assert.equal(pickCurrentPermanence([evening, late], at(22, 15))?.id, 'ev2');
    assert.equal(pickCurrentPermanence([evening], at(19, 40))?.id, 'ev1');
    assert.equal(pickCurrentPermanence([evening], at(19, 20)), null);
    assert.equal(pickCurrentPermanence([evening], at(23)), null);
});

test('assignment: present in the permanence and free; outside permanences, free', () => {
    assert.equal(assignRefusal({permanenceOn: true, present: true, otherOpenTicket: false}), null);
    assert.equal(assignRefusal({permanenceOn: true, present: false, otherOpenTicket: false}), 'not_present');
    assert.equal(assignRefusal({permanenceOn: true, present: true, otherOpenTicket: true}), 'busy');
    assert.equal(assignRefusal({permanenceOn: false, present: false, otherOpenTicket: false}), null);
    assert.equal(assignRefusal({permanenceOn: false, present: false, otherOpenTicket: true}), 'busy');
});

const PERMS: Record<string, string[]> = {
    vol: ['tickets.send_message'],
    renfort: ['tickets.send_message'],
    ref: ['tickets.read_all', 'tickets.attribute', 'tickets.send_message_all'],
    redac: ['newsletters.manage'],
};

function build(opts: {as?: string; permanence?: typeof evening | null; tickets?: OpenTicket[]} = {}) {
    const present = new Map<string, Date>([['vol', at(19, 55)]]);
    const notified: string[] = [];
    const deps: PresenceDeps = {
        authenticate: async () => opts.as ?? 'vol',
        getPermissions: async (id) => PERMS[id] ?? [],
        currentPermanence: async () => (opts.permanence === undefined ? evening : opts.permanence),
        presences: async () => [...present].map(([userId, joinedAt]) => ({userId, joinedAt})),
        join: async (_e, userId) => void (present.has(userId) || present.set(userId, at(20, 30))),
        leave: async (_e, userId) => void present.delete(userId),
        registeredUserIds: async () => ['vol', 'absent'],
        users: async (ids) => ids.map(id => ({id, name: id.toUpperCase(), image: null})),
        openTicketsOf: async (ids) => (opts.tickets ?? []).filter(t => ids.includes(t.assignedUserId)),
        notify: async (event) => void notified.push(event),
        reinforcementCalls: async () => ({count: 2, lastAt: at(21, 15)}),
    };
    const app = Fastify();
    registerPresenceRoutes(app, deps);
    return {app, present, notified};
}

test('join: registered or reinforcement, only volunteers who can take Ã©coutes, only during a permanence', async () => {
    const reinforcement = build({as: 'renfort'});
    assert.equal((await reinforcement.app.inject({method: 'POST', url: '/v1/permanence/join'})).statusCode, 200);
    assert.ok(reinforcement.present.has('renfort'));
    assert.deepEqual(reinforcement.notified, ['presenceUpdate']);
    // Joining twice changes nothing
    await reinforcement.app.inject({method: 'POST', url: '/v1/permanence/join'});
    assert.equal(reinforcement.present.size, 2);

    assert.equal((await build({as: 'redac'}).app.inject({method: 'POST', url: '/v1/permanence/join'})).statusCode, 403);
    assert.equal((await build({permanence: null}).app.inject({method: 'POST', url: '/v1/permanence/join'})).statusCode, 409);
});

test('presence: volunteers see their own state, managers the whole team', async () => {
    const vol = (await build().app.inject('/v1/permanence/presence')).json();
    assert.deepEqual(vol.me, {present: true, canJoin: true, registered: true});
    assert.equal(vol.team, null);
    assert.equal(vol.reinforcement, null);

    const tickets: OpenTicket[] = [
        {id: 42, channelId: 'chan42', assignedUserId: 'vol', statusName: 'started'},
        {id: 41, channelId: 'chan41', assignedUserId: 'vol', statusName: 'closed'},
    ];
    const manager = build({as: 'ref', tickets});
    await build({as: 'renfort'}).app.inject({method: 'POST', url: '/v1/permanence/join'});
    manager.present.set('renfort', at(20, 30));
    const {team, reinforcement} = (await manager.app.inject('/v1/permanence/presence')).json();
    // Managers see how often reinforcement was called during this permanence
    assert.deepEqual(reinforcement, {count: 2, lastAt: '2026-11-27T21:15:00.000Z'});
    assert.deepEqual(team.present.map((p: any) => [p.id, p.registered, p.status, p.ticket?.reference ?? null, p.transmissionsDue]), [
        ['vol', true, 'in_ticket', '00042', 1],
        ['renfort', false, 'available', null, 0],
    ]);
    assert.deepEqual(team.expected, [{id: 'absent', name: 'ABSENT'}]);
});

test('leave: oneself or, for managers, someone else; never in the middle of an Ã©coute', async () => {
    const busy = build({tickets: [{id: 42, channelId: 'chan42', assignedUserId: 'vol', statusName: 'started'}]});
    const refused = await busy.app.inject({method: 'POST', url: '/v1/permanence/leave'});
    assert.equal(refused.statusCode, 409);
    assert.deepEqual(refused.json(), {error: 'in_ticket', reference: '00042'});

    const free = build();
    assert.equal((await free.app.inject({method: 'POST', url: '/v1/permanence/leave'})).statusCode, 200);
    assert.equal(free.present.has('vol'), false);

    const other = build({as: 'renfort'});
    assert.equal((await other.app.inject({method: 'POST', url: '/v1/permanence/leave', payload: {userId: 'vol'}})).statusCode, 403);
    const manager = build({as: 'ref'});
    assert.equal((await manager.app.inject({method: 'POST', url: '/v1/permanence/leave', payload: {userId: 'vol'}})).statusCode, 200);
    assert.equal(manager.present.has('vol'), false);
});

test('permanence chat: the permanence the app shows, with whether it is running, over or coming', async () => {
    const show = async (permanence: typeof evening | null) => {
        const app = Fastify();
        registerPresenceRoutes(app, {
            ...({} as PresenceDeps),
            authenticate: async () => 'vol',
            getPermissions: async () => [],
            chatPermanence: async () => permanence,
        });
        return (await app.inject({url: '/v1/permanence/chat'})).json();
    };
    assert.deepEqual(await show(null), {permanence: null});
    const coming = await show({...evening, start: new Date(Date.now() + 3600_000), end: new Date(Date.now() + 7200_000)});
    assert.equal(coming.permanence.state, 'upcoming');
    assert.equal(coming.permanence.channelId, 'perm1');
    const over = await show({...evening, start: new Date(Date.now() - 7200_000), end: new Date(Date.now() - 600_000)});
    assert.equal(over.permanence.state, 'ended');
    const running = await show({...evening, start: new Date(Date.now() - 600_000), end: new Date(Date.now() + 600_000)});
    assert.equal(running.permanence.state, 'current');
});

test('permanence chat: signed-in members only', async () => {
    const app = Fastify();
    registerPresenceRoutes(app, {...({} as PresenceDeps), authenticate: async () => null, chatPermanence: async () => evening});
    assert.equal((await app.inject({url: '/v1/permanence/chat'})).statusCode, 401);
});

test('reinforcement: managers only, during a permanence, once every ten minutes', async () => {
    const calls: string[] = [];
    const make = (as: string, permanence?: typeof evening | null, retry = false) => {
        const app = Fastify();
        registerPresenceRoutes(app, {
            authenticate: async () => as,
            getPermissions: async (id) => PERMS[id] ?? [],
            currentPermanence: async () => (permanence === undefined ? evening : permanence),
            notify: async () => undefined,
            callReinforcement: async (e) => {
                calls.push(e.id);
                return retry ? {retryAt: new Date('2026-12-02T20:10:00Z')} : {sent: 4};
            },
        } as unknown as PresenceDeps);
        return app;
    };
    assert.equal((await make('vol').inject({method: 'POST', url: '/v1/permanence/reinforcement'})).statusCode, 403);
    assert.equal((await make('ref', null).inject({method: 'POST', url: '/v1/permanence/reinforcement'})).statusCode, 409);
    const ok = await make('ref').inject({method: 'POST', url: '/v1/permanence/reinforcement'});
    assert.deepEqual(ok.json(), {success: true, sent: 4});
    const soon = await make('ref', undefined, true).inject({method: 'POST', url: '/v1/permanence/reinforcement'});
    assert.equal(soon.statusCode, 429);
    assert.equal(soon.json().retryAt, '2026-12-02T20:10:00.000Z');
    assert.deepEqual(calls, [evening.id, evening.id]);
});
