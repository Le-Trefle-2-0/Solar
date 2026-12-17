import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {registerTicketsRoutes} from './tickets.js';
import {signWidgetSession} from '../../lib/widgetSession.js';

process.env.WS_GUEST_SECRET = 'test-secret';

/** Ticket ids written to by the routes under test, and ticket ids looked up. */
const writes: number[] = [];
const lookups: number[] = [];
/** Status of ticket 1. */
let ticketStatus = 'closed';

/** A manager's role: assigning, reading and writing in every écoute, when active (#334). */
const MANAGER = ['tickets.attribute', 'tickets.read_all', 'tickets.send_message_all', 'tickets.send_message', 'tickets.close'];

async function build(perms: string[], authedAs: string | null, assignedUserId: string | null = null, managerIds: string[] = [], ownerId: string | null = null) {
    const app = Fastify();
    await app.register(cookie);
    await registerTicketsRoutes(app, {
        authenticate: async () => authedAs,
        getPermissions: async () => perms,
        findTicketByChannelId: async (channelId) => channelId === 'c' ? {assignedUserId} : null,
        findTicketById: async (id) => {
            lookups.push(id);
            return id === 1 ? {assignedUserId, channelId: 'c', statusName: ticketStatus} : null;
        },
        updateTicket: async (id) => {
            writes.push(id);
            return {id};
        },
        managerIds: async () => managerIds,
        ownerId: async () => ownerId,
    });
    return app;
}

type App = Awaited<ReturnType<typeof build>>;
const post = async (app: App, url: string, payload: object) =>
    (await app.inject({method: 'POST', url, payload})).statusCode;

for (const [url, payload, perm] of [
    ['/v1/tickets/assign', {ticketID: 1, assignmentID: 'someone'}, 'tickets.attribute'],
    ['/v1/tickets/transmission', {channelID: 'c', problematic: 'p', observations: 'o'}, 'tickets.transmission'],
] as const) {
    test(`${url}: 401 without authentication`, async () => {
        assert.equal(await post(await build([], null), url, payload), 401);
    });

    test(`${url}: 403 without ${perm}`, async () => {
        assert.equal(await post(await build(['tickets.close'], 'user1'), url, payload), 403);
    });
}

const find = (app: App, channelID: string) => post(app, '/v1/tickets/findBy/channelID', {channelID});

test('findBy: 401 without authentication', async () => {
    assert.equal(await find(await build([], null), 'c'), 401);
});

test('findBy: 403 without tickets.read_all, whether or not the ticket exists', async () => {
    const app = await build(['tickets.close'], 'user1', 'someone-else');
    assert.equal(await find(app, 'c'), 403);
    assert.equal(await find(app, 'missing'), 403);
});

/** user1, active manager of the permanence */
const activeManager = () => build(MANAGER, 'user1', null, ['user1']);

test('findBy (#333): the active manager, never a role alone', async () => {
    assert.equal(await find(await activeManager(), 'c'), 200);
    for (const perms of [['tickets.read_all'], ['admin.sudo'], MANAGER]) {
        assert.equal(await find(await build(perms, 'user1', 'vol'), 'c'), 403, perms.join());
    }
    // A manager registered as a listener, while another runs the permanence
    assert.equal(await find(await build(MANAGER, 'user1', 'vol', ['ref']), 'c'), 403);
});

test('findBy: the owner opens every live écoute, even with no permanence running', async () => {
    assert.equal(await find(await build(MANAGER, 'owner', 'vol', [], 'owner'), 'c'), 200);
    assert.equal(await find(await build(MANAGER, 'owner', 'vol', ['ref'], 'owner'), 'c'), 200);
    // Not another admin
    assert.equal(await find(await build(['admin.sudo', ...MANAGER], 'adm', 'vol', ['ref'], 'owner'), 'c'), 403);
});

test('assign: still for the active managers only, not the owner', async () => {
    assert.equal(await post(await build(MANAGER, 'owner', null, ['ref'], 'owner'), '/v1/tickets/assign', {ticketID: 1, assignmentID: 'x'}), 403);
});

test('findBy: 200 for the assigned user who may still listen, 403 without tickets.send_message (#249)', async () => {
    assert.equal(await find(await build(['tickets.send_message'], 'user1', 'user1'), 'c'), 200);
    assert.equal(await find(await build([], 'user1', 'user1'), 'c'), 403);
});

test('findBy: numeric ID is not a fallback', async () => {
    assert.equal(await find(await activeManager(), '1'), 404);
});

const edits = [
    ['/v1/tickets/update-categories', {ticketID: 1, categories: ['x']}],
    ['/v1/tickets/submit-feedback', {ticketID: 1, feedback: {age: '19-25'}}],
] as const;

for (const [url, payload] of edits) {
    test(`${url}: rejected without access to the ticket, nothing written`, async () => {
        writes.length = 0;
        assert.equal(await post(await build([], null), url, payload), 401);
        assert.equal(await post(await build(['tickets.close'], 'user1', 'someone-else'), url, payload), 403);
        assert.deepEqual(writes, []);
    });

    test(`${url}: allowed for the assigned user and the active manager (#333)`, async () => {
        assert.equal(await post(await build(['tickets.send_message'], 'user1', 'user1'), url, payload), 200);
        // Still assigned, but the role no longer allows listening (#249)
        assert.equal(await post(await build([], 'user1', 'user1'), url, payload), 403);
        assert.equal(await post(await activeManager(), url, payload), 200);
        assert.equal(await post(await build(['tickets.read_all', 'tickets.send_message_all'], 'user1', 'vol'), url, payload), 403);
    });
}

test('submit-feedback: a visitor may only rate their own ticket', async () => {
    const send = async (channelId: string) => {
        const exp = Date.now() + 60_000;
        return (await build([], null)).inject({
            method: 'POST', url: '/v1/tickets/submit-feedback', payload: edits[1][1],
            cookies: {
                widget_channel: channelId, widget_uid: 'guest_1', widget_exp: String(exp),
                widget_sig: signWidgetSession(channelId, 'guest_1', exp),
            },
        });
    };
    const own = await send('c');
    assert.equal(own.statusCode, 200);
    assert.deepEqual(own.json(), {success: true});
    assert.equal((await send('other')).statusCode, 401);
});

test('submit-feedback: no ticket is looked up before the caller is known', async () => {
    lookups.length = 0;
    assert.equal(await post(await build([], null), '/v1/tickets/submit-feedback', edits[1][1]), 401);
    assert.deepEqual(lookups, []);
});

test('submit-feedback: refused while the écoute is still open, nothing written', async () => {
    writes.length = 0;
    try {
        for (const status of ['waiting', 'started']) {
            ticketStatus = status;
            assert.equal(await post(await activeManager(), '/v1/tickets/submit-feedback', edits[1][1]), 409);
        }
        ticketStatus = 'commented';
        assert.equal(await post(await activeManager(), '/v1/tickets/submit-feedback', edits[1][1]), 200);
    } finally {
        ticketStatus = 'closed';
    }
    assert.deepEqual(writes, [1]);
});


test('submit-feedback: only the form choices, and a tiny body (#243)', async () => {
    const app = await activeManager();
    const send = (feedback: unknown) => app.inject({method: 'POST', url: '/v1/tickets/submit-feedback', payload: {ticketID: 1, feedback}});
    assert.equal((await send({age: '19-25', feeling: 'un peu', location: 'France', region: 'Bretagne'})).statusCode, 200);
    assert.equal((await send({age: 'x'.repeat(50)})).statusCode, 400);
    assert.equal((await send({gender: 'anything'})).statusCode, 400);
    assert.equal((await send({extra: 'field'})).statusCode, 400);
    assert.equal((await send({region: 'x'.repeat(65)})).statusCode, 400);
    // ~50 MB payloads are cut off by the body limit before any parsing
    assert.equal((await send({region: 'x'.repeat(10_000)})).statusCode, 413);
});

test('assign (#334): the active managers only, not a manager who is a listener today', async () => {
    const url = '/v1/tickets/assign';
    // Malformed on purpose: past the permission check, refused before any lookup
    const payload = {ticketID: 'x', assignmentID: 'someone'};
    assert.equal(await post(await build(MANAGER, 'user1', null, ['ref']), url, payload), 403);
    assert.equal(await post(await build(['admin.sudo'], 'user1', null, []), url, payload), 403);
    assert.equal(await post(await activeManager(), url, payload), 400);
});

const historyApp = async (viewer: {isOwner?: boolean; managed?: {from: Date; to: Date}[]}) => {
    const app = Fastify();
    await registerTicketsRoutes(app, {
        authenticate: async () => 'archivist',
        getPermissions: async () => ['management.ticket_history'],
        findTicketByChannelId: async () => null,
        findTicketById: async () => ({assignedUserId: 'vol', channelId: 'c', statusName: 'commented', createdAt: new Date(0), updatedAt: new Date(600_000)}),
        updateTicket: async () => ({}),
        managerIds: async () => [],
        findEndedTicket: async (channelId) => channelId === 'c' ? {
            id: 1, createdAt: new Date(0), updatedAt: new Date(600_000), discordUserID: 'hash', metadata: {x: 1},
            assignedUserId: 'vol', problematic: 'p', observations: 'o', statusName: 'commented',
        } : null,
        historyViewer: async (userId) => ({userId, isOwner: !!viewer.isOwner, managed: viewer.managed ?? []}),
    });
    return app;
};

test('history (#333): an ended écoute with its transmission for the history, never its conversation', async () => {
    // Active manager of the permanence while it ran
    const app = await historyApp({managed: [{from: new Date(0), to: new Date(60_000)}]});
    const res = await app.inject('/v1/tickets/history/c');
    assert.equal(res.statusCode, 200);
    const {ticket} = res.json();
    assert.equal(ticket.observations, 'o');
    assert.equal(ticket.duration, 600);
    assert.equal(ticket.discordUserID, undefined);
    assert.equal((await app.inject('/v1/tickets/history/other')).statusCode, 404);
    // Sorting it by category, without reading it
    assert.equal(await post(app, '/v1/tickets/update-categories', {ticketID: 1, categories: ['x']}), 200);
    // Its conversation and details stay closed (the messages route is the channel rule's)
    assert.equal(await post(app, '/v1/tickets/findBy/channelID', {channelID: 'c'}), 403);

    const volunteer = await build(['tickets.send_message'], 'user1', 'user1');
    assert.equal((await volunteer.inject('/v1/tickets/history/c')).statusCode, 403);
});

test('history: the permission opens the page, not the écoutes the member took no part in; the owner sees them all', async () => {
    const outsider = await historyApp({managed: [{from: new Date(700_000), to: new Date(900_000)}]});
    assert.equal((await outsider.inject('/v1/tickets/history/c')).statusCode, 404);
    assert.equal(await post(outsider, '/v1/tickets/update-categories', {ticketID: 1, categories: ['x']}), 403);

    const owner = await historyApp({isOwner: true});
    assert.equal((await owner.inject('/v1/tickets/history/c')).statusCode, 200);
    assert.equal(await post(owner, '/v1/tickets/update-categories', {ticketID: 1, categories: ['x']}), 200);
});
