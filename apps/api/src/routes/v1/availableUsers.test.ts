import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {registerAvailableUsersRoutes, type AvailableUsersDeps} from './availableUsers.js';

process.env.DISCORD_ID_HASH_SECRET ??= 'test-secret';

// Extra columns a careless query could return: the route must strip them.
const leaky = [
    {id: 'u1', name: 'Alice', email: 'a@x.fr', birthDate: '2000-01-01', idCardFileId: 'f1', addressCity: 'Paris'},
    {id: 'u2', name: 'Bob', email: 'b@x.fr', casierFileId: 'f2'},
];

interface CallOpts {
    as?: string | null;
    perms?: string[];
    recent?: string[];
    since?: Date[];
    present?: string[] | null;
    busy?: string[];
    /** Active managers of the permanence (#334); the caller by default */
    managers?: string[];
}

async function call(url: string, opts: CallOpts = {}) {
    const app = Fastify();
    const deps: AvailableUsersDeps = {
        authenticate: async () => (opts.as === undefined ? 'caller' : opts.as),
        getPermissions: async () => opts.perms ?? ['tickets.attribute'],
        isActiveManager: async (userId, perms) =>
            (opts.managers ?? ['caller']).includes(userId) && (perms.includes('tickets.attribute') || perms.includes('admin.sudo')),
        findTicketByChannelId: async (id) => (id === 'c' ? {discordUserID: 'd1'} : null),
        findUsers: async () => leaky as any,
        findAssignments: async (_ids, since) => {
            opts.since?.push(since);
            return (opts.recent ?? []).map(userId => ({userId, at: new Date('2026-11-20T10:00:00Z')}));
        },
        assignable: async () => ({
            permanenceOn: opts.present !== null && opts.present !== undefined,
            present: new Set(opts.present ?? []),
            busy: new Set(opts.busy ?? []),
        }),
    };
    await registerAvailableUsersRoutes(app, deps);
    const res = await app.inject(url);
    return {status: res.statusCode, body: res.statusCode === 200 ? res.json() : null};
}

test('getAvailable: 401 without authentication', async () => {
    assert.equal((await call('/v1/events/getAvailable?channelID=c', {as: null})).status, 401);
});

test('getAvailable: 403 without tickets.attribute', async () => {
    assert.equal((await call('/v1/events/getAvailable?channelID=c', {perms: ['tickets.read_all']})).status, 403);
});

test('getAvailable: 400 without channelID (no "every user" fallback)', async () => {
    assert.equal((await call('/v1/events/getAvailable')).status, 400);
});

test('getAvailable: 404 for an unknown channel (no "every user" fallback)', async () => {
    assert.equal((await call('/v1/events/getAvailable?channelID=nope')).status, 404);
});

test('getAvailable: only id and name, recently assigned users excluded', async () => {
    const {status, body} = await call('/v1/events/getAvailable?channelID=c', {recent: ['u2']});
    assert.equal(status, 200);
    assert.deepEqual(body, [{id: 'u1', name: 'Alice'}]);
});

test('getAvailable: one list of ineligible volunteers, id, name and when they may again', async () => {
    const since: Date[] = [];
    const {status, body} = await call('/v1/events/getAvailable?channelID=c&lists=ineligible', {recent: ['u1', 'u1'], since});
    assert.equal(status, 200);
    // Same person at most once every 30 days, text and voice alike
    assert.deepEqual(body, {ineligible: [{id: 'u1', name: 'Alice', until: '2026-12-20T10:00:00.000Z'}]});
    assert.ok(Math.abs(Date.now() - since[0].getTime() - 30 * 24 * 3600_000) < 60_000);
});

test('getAvailable: withIneligible=1 keeps them, after the others, with when they may again (a warning, not a lock)', async () => {
    const {status, body} = await call('/v1/events/getAvailable?channelID=c&withIneligible=1', {recent: ['u1']});
    assert.equal(status, 200);
    assert.deepEqual(body, [{id: 'u2', name: 'Bob'}, {id: 'u1', name: 'Alice', until: '2026-12-20T10:00:00.000Z'}]);
    // Still only the present and free ones
    assert.deepEqual((await call('/v1/events/getAvailable?channelID=c&withIneligible=1', {recent: ['u1'], present: ['u1', 'u2'], busy: ['u1']})).body, [{id: 'u2', name: 'Bob'}]);
});

test('getAvailable: during a permanence, only volunteers who joined it and are not in an écoute', async () => {
    assert.deepEqual((await call('/v1/events/getAvailable?channelID=c', {present: ['u2']})).body, [{id: 'u2', name: 'Bob'}]);
    assert.deepEqual((await call('/v1/events/getAvailable?channelID=c', {present: ['u1', 'u2'], busy: ['u1']})).body, [{id: 'u2', name: 'Bob'}]);
    assert.deepEqual((await call('/v1/events/getAvailable?channelID=c', {present: []})).body, []);
    // Outside permanences: anyone free
    assert.deepEqual((await call('/v1/events/getAvailable?channelID=c', {busy: ['u2']})).body, [{id: 'u1', name: 'Alice'}]);
});

test('getAvailable: for the active managers only (#334), not a manager who is a listener today', async () => {
    assert.equal((await call('/v1/events/getAvailable?channelID=c', {managers: ['someone-else']})).status, 403);
    assert.equal((await call('/v1/events/getAvailable?channelID=c', {managers: []})).status, 403);
});

test('getAvailable: admin.sudo is accepted', async () => {
    assert.equal((await call('/v1/events/getAvailable?channelID=c', {perms: ['admin.sudo']})).status, 200);
});
