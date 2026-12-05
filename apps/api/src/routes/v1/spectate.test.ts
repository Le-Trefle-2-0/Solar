import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {registerSpectateRoutes, type SpectateDeps, type SpectateRequestRow} from './spectate.js';
import {isOpenRequest, requestRefusal} from '../../lib/spectate.js';
import {canReadChannel, canWriteChannel} from '../../lib/channelAccess.js';

const PERMS: Record<string, string[]> = {
    trainee: ['tickets.spectate', 'permanence.register'],
    trainee2: ['tickets.spectate'],
    vol: ['tickets.send_message'],
    ref: ['tickets.read_all', 'tickets.attribute', 'tickets.send_message_all'],
    ref2: ['tickets.read_all', 'tickets.attribute', 'tickets.send_message_all'],
};
const permanence = {id: 'ev1', title: 'Permanence', start: new Date(0), end: new Date(8.64e15), channelID: 'perm1'};

test('asking: trainees only, from the channel of the permanence on now, one request at a time', () => {
    const base = {permissions: PERMS.trainee, permanenceChannelId: 'perm1', channelId: 'perm1', hasOpenRequest: false};
    assert.equal(requestRefusal(base), null);
    assert.equal(requestRefusal({...base, permissions: PERMS.vol}), 'forbidden');
    assert.equal(requestRefusal({...base, permanenceChannelId: null}), 'no_permanence');
    assert.equal(requestRefusal({...base, channelId: '1'}), 'wrong_channel');
    assert.equal(requestRefusal({...base, channelId: 'chan42'}), 'wrong_channel');
    assert.equal(requestRefusal({...base, hasOpenRequest: true}), 'already_requested');
});

test('a request is open while pending or approved, during the permanence it was made in', () => {
    const ticket = (statusName: string) => ({id: 1, channelId: 'c', statusName});
    assert.equal(isOpenRequest({status: 'pending', ticket: null, eventId: 'ev1'}, 'ev1'), true);
    assert.equal(isOpenRequest({status: 'approved', ticket: null, eventId: 'ev1'}, 'ev1'), true);
    // The permanence ended (or another one runs): watch mode is over
    assert.equal(isOpenRequest({status: 'approved', ticket: null, eventId: 'ev1'}, 'ev2'), false);
    assert.equal(isOpenRequest({status: 'pending', ticket: null, eventId: 'ev1'}, null), false);
    // Older approvals, for one écoute: while it is open
    assert.equal(isOpenRequest({status: 'approved', ticket: ticket('started'), eventId: 'ev1'}, null), true);
    assert.equal(isOpenRequest({status: 'approved', ticket: ticket('closed'), eventId: 'ev1'}, 'ev1'), false);
    assert.equal(isOpenRequest({status: 'refused', ticket: null, eventId: 'ev1'}, 'ev1'), false);
    assert.equal(isOpenRequest({status: 'ended', ticket: ticket('started'), eventId: 'ev1'}, 'ev1'), false);
});

test('observers read the écoute, never write in it, and only while their role allows it', () => {
    const channel = {channelId: 'chan42', assignedUserId: 'vol', isPermanence: false, spectatorIds: ['trainee']};
    assert.equal(canReadChannel({...channel, userId: 'trainee', permissions: PERMS.trainee}), true);
    assert.equal(canWriteChannel({...channel, userId: 'trainee', permissions: PERMS.trainee}), false);
    // Approved, but the role lost the permission since
    assert.equal(canReadChannel({...channel, userId: 'trainee', permissions: []}), false);
    // Another trainee, not in watch mode
    assert.equal(canReadChannel({...channel, userId: 'trainee2', permissions: PERMS.trainee2}), false);
});

function build(as: string, opts: {permanence?: typeof permanence | null; requests?: SpectateRequestRow[]; managers?: string[]} = {}) {
    const requests: SpectateRequestRow[] = opts.requests ?? [];
    const posts: {channelId: string; content: string}[] = [];
    const notified: string[] = [];
    const live = () => requests.filter(r => r.status === 'pending' || r.status === 'approved');
    const deps: SpectateDeps = {
        authenticate: async () => as,
        getPermissions: async (id) => PERMS[id] ?? [],
        currentPermanence: async () => (opts.permanence === undefined ? permanence : opts.permanence),
        managerIds: async () => opts.managers ?? ['ref'],
        requestsOfUser: async (userId) => live().filter(r => r.userId === userId),
        liveRequests: async () => live(),
        findRequest: async (id) => requests.find(r => r.id === id) ?? null,
        create: async (eventId, userId) => void requests.push({
            id: `r${requests.length + 1}`, eventId, userId, status: 'pending', ticket: null, userName: userId.toUpperCase(), createdAt: new Date(),
        }),
        update: async (id, data) => {
            requests.find(x => x.id === id)!.status = data.status;
        },
        openTicketCount: async () => 3,
        userName: async (id) => id.toUpperCase(),
        postInPermanence: async (channelId, _author, content) => void posts.push({channelId, content}),
        notify: async (_room, event) => void notified.push(event),
    };
    const app = Fastify();
    registerSpectateRoutes(app, deps);
    return {app, requests, posts, notified};
}

const post = (app: ReturnType<typeof Fastify>, url: string, payload: unknown = {}) => app.inject({method: 'POST', url, payload: payload as any});

test('a trainee asks from the permanence channel; a second request waits for the first', async () => {
    const {app, requests, notified} = build('trainee');
    assert.equal((await post(app, '/v1/permanence/spectate', {channelId: 'perm1'})).statusCode, 200);
    assert.equal(requests[0].status, 'pending');
    assert.ok(notified.includes('spectateUpdate'));
    assert.equal((await post(app, '/v1/permanence/spectate', {channelId: 'perm1'})).json().error, 'already_requested');
    assert.equal((await post(app, '/v1/permanence/spectate', {channelId: '1'})).statusCode, 409);

    const me = (await app.inject({method: 'GET', url: '/v1/permanence/spectate'})).json();
    assert.equal(me.me.request.status, 'pending');
    assert.equal(me.manage, null, 'trainees never see the other requests');
});

test('only trainees may ask, and only during a permanence', async () => {
    assert.equal((await post(build('vol').app, '/v1/permanence/spectate', {channelId: 'perm1'})).statusCode, 403);
    const none = await post(build('trainee', {permanence: null}).app, '/v1/permanence/spectate', {channelId: 'perm1'});
    assert.equal(none.json().error, 'no_permanence');
});

const pending = (): SpectateRequestRow => ({id: 'r1', eventId: 'ev1', userId: 'trainee', status: 'pending', ticket: null, userName: 'TRAINEE', createdAt: new Date()});

test('#335: the active manager approves once, for every open écoute; the permanence chat says so', async () => {
    const {app, requests, posts, notified} = build('ref', {requests: [pending()]});
    const view = (await app.inject({method: 'GET', url: '/v1/permanence/spectate'})).json();
    assert.equal(view.manage.requests[0].user.name, 'TRAINEE');
    assert.equal(view.manage.openTickets, 3);

    // No écoute to choose any more
    assert.equal((await post(app, '/v1/permanence/spectate/r1/approve')).statusCode, 200);
    assert.equal(requests[0].status, 'approved');
    // In the permanence's chat, never in the écoutes
    assert.deepEqual(posts.map(p => p.channelId), ['perm1']);
    assert.match(posts[0].content, /TRAINEE .* observe les écoutes de la permanence en lecture seule, avec l'accord de REF/);
    assert.ok(notified.includes('permissionsUpdate'), 'the trainee\'s sockets and sidebar follow every open écoute');
    // Already decided
    assert.equal((await post(app, '/v1/permanence/spectate/r1/refuse')).json().error, 'not_pending');
});

test('#334: only the active managers decide, not a manager who is a listener today', async () => {
    for (const who of ['trainee', 'vol', 'ref2']) {
        const {app, requests} = build(who, {requests: [pending()]});
        assert.equal((await post(app, '/v1/permanence/spectate/r1/approve')).statusCode, 403);
        assert.equal((await post(app, '/v1/permanence/spectate/r1/refuse')).statusCode, 403);
        assert.equal(requests[0].status, 'pending');
        const view = (await app.inject({method: 'GET', url: '/v1/permanence/spectate'})).json();
        assert.equal(view.manage, null);
    }
    const {app, requests} = build('ref', {requests: [pending()]});
    assert.equal((await post(app, '/v1/permanence/spectate/r1/refuse')).statusCode, 200);
    assert.equal(requests[0].status, 'refused');
});

test('the trainee or the active manager stops watching; others cannot; it ends with the permanence', async () => {
    const approved = (): SpectateRequestRow => ({...pending(), status: 'approved'});

    const other = build('trainee2', {requests: [approved()]});
    assert.equal((await post(other.app, '/v1/permanence/spectate/r1/end')).statusCode, 404);

    const self = build('trainee', {requests: [approved()]});
    assert.equal((await post(self.app, '/v1/permanence/spectate/r1/end')).statusCode, 200);
    assert.equal(self.requests[0].status, 'ended');
    assert.deepEqual(self.posts, [{channelId: 'perm1', content: "TRAINEE n'observe plus les écoutes de la permanence."}]);

    const byManager = build('ref', {requests: [approved()]});
    assert.equal((await post(byManager.app, '/v1/permanence/spectate/r1/end')).statusCode, 200);
    assert.match(byManager.posts[0].content, /arrêté par REF/);

    // The permanence is over: so is watch mode, and a new request can be made in the next one
    const next = {...permanence, id: 'ev2', channelID: 'perm2'};
    const finished = build('trainee', {permanence: next, requests: [approved()]});
    assert.equal((await finished.app.inject({method: 'GET', url: '/v1/permanence/spectate'})).json().me.request, null);
    assert.equal(finished.requests[0].status, 'ended');
    assert.equal((await post(finished.app, '/v1/permanence/spectate', {channelId: 'perm2'})).statusCode, 200);
});
