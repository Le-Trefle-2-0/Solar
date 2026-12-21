import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {registerVoiceRoutes, type VoiceRouteDeps} from './voice.js';
import {authorizeVoice, type InternalVoiceDeps} from './internalVoice.js';
import {issueVoiceToken} from '../../lib/voiceToken.js';

const SECRET = 'voice-route-secret';
const NOW = 1_800_000_000_000;

type T = {id: number; channelId: string; statusName: string; voice: boolean; source: string; discordUserID: string; assignedUserId: string | null; voiceSupportAt?: Date | null};
const tickets = (): Record<string, T> => ({
    web: {id: 1, channelId: 'web', statusName: 'started', voice: false, source: 'web', discordUserID: 'web:abc', assignedUserId: 'vol'},
    disc: {id: 2, channelId: 'disc', statusName: 'started', voice: false, source: 'discord', discordUserID: '123456789', assignedUserId: 'vol'},
    waiting: {id: 3, channelId: 'waiting', statusName: 'waiting', voice: false, source: 'web', discordUserID: 'web:x', assignedUserId: null},
    live: {id: 4, channelId: 'live', statusName: 'started', voice: true, source: 'web', discordUserID: 'web:y', assignedUserId: 'vol'},
});

async function setup(opts: {as?: string | null; perms?: string[]; write?: boolean; session?: string | null} = {}) {
    const db = tickets();
    const sent: {channelId: string; event: string; data: any; audience?: string}[] = [];
    const deps: VoiceRouteDeps = {
        authenticate: async () => (opts.as === undefined ? 'vol' : opts.as),
        getPermissions: async () => opts.perms ?? ['tickets.launch_voice', 'tickets.send_message'],
        canWrite: async () => opts.write ?? true,
        findTicket: async (c) => db[c] ?? null,
        setVoice: async (id) => {
            Object.values(db).find(t => t.id === id)!.voice = true;
        },
        endVoice: async (channelId) => {
            db[channelId].voice = false;
            sent.push({channelId, event: 'ticketVoice', data: {channelId, voice: false}});
        },
        readWidgetSession: () => (opts.session ? {channelId: opts.session} : null),
        notify: async (channelId, event, data, audience) => {
            sent.push({channelId, event, data, audience});
        },
        secret: () => SECRET,
        appUrl: 'https://solar.example',
        now: () => NOW,
        fetchRooms: async () => [
            {type: 'permanence', channelId: 'perm', participants: [{peerId: 'x', name: 'Alice', muted: false}]},
            {type: 'ticket', channelId: 'live', volunteer: true, visitor: true},
            {type: 'ticket', channelId: 'other', volunteer: true, visitor: false},
            {type: 'direct', channelId: 'dm-ab', participants: [{peerId: 'y', name: 'Vol', muted: false}]},
        ],
        findAssignedChannelIds: async (u) => (u === 'vol' ? ['live'] : []),
        findDirectParticipants: async (c) => (c === 'dm-ab' ? ['vol', 'other'] : []),
        // The active manager of the permanence (#334)
        isActiveManager: async (u, perms) => u === 'rbe' && (perms.includes('tickets.attribute') || perms.includes('admin.sudo')),
        setSupport: async (id, at) => {
            Object.values(db).find(t => t.id === id)!.voiceSupportAt = at;
        },
        endSupport: async (channelId) => {
            sent.push({channelId, event: 'supportEnded', data: null});
        },
        supporterIds: async (except) => ['rbe', 'resp'].filter(id => id !== except),
        canListenIn: async (u) => u === 'rbe' || u === 'resp',
        supportRequests: async () => Object.values(db).filter(t => t.voiceSupportAt && t.voice && t.statusName === 'started')
            .map(t => ({channelId: t.channelId, ticketId: t.id, volunteerName: 'Vol', at: t.voiceSupportAt!.toISOString()})),
        userName: async () => 'Vol',
        notifyUser: async (userId, event, data) => {
            sent.push({channelId: `user:${userId}`, event, data});
        },
        pushSupport: (ids) => {
            sent.push({channelId: 'push', event: 'push', data: ids});
        },
    };
    const app = Fastify();
    await registerVoiceRoutes(app, deps);
    return {app, db, sent};
}

test('voice ticket: only a volunteer with launch_voice and write access, on a ticket in progress', async () => {
    const post = async (s: Awaited<ReturnType<typeof setup>>, channelId: string) =>
        (await s.app.inject({method: 'POST', url: '/v1/voice/tickets', payload: {channelId}})).statusCode;
    assert.equal(await post(await setup({as: null}), 'web'), 401);
    assert.equal(await post(await setup({perms: ['tickets.send_message']}), 'web'), 403);
    assert.equal(await post(await setup({write: false}), 'web'), 403);
    assert.equal(await post(await setup(), 'waiting'), 409);
    assert.equal(await post(await setup(), 'nope'), 404);
});

test('voice ticket (website): marks the ticket and tells the widget, no bot link', async () => {
    const s = await setup();
    const res = await s.app.inject({method: 'POST', url: '/v1/voice/tickets', payload: {channelId: 'web'}});
    assert.equal(res.statusCode, 200);
    assert.equal(s.db.web.voice, true);
    assert.deepEqual(s.sent.map(e => [e.event, e.audience]), [['ticketVoice', undefined]]);
    assert.equal(res.json().link, null);
});

test('voice ticket (Discord): the bot gets a signed link for the Discord user', async () => {
    const s = await setup();
    const res = await s.app.inject({method: 'POST', url: '/v1/voice/tickets', payload: {channelId: 'disc'}});
    assert.equal(res.statusCode, 200);
    const invite = s.sent.find(e => e.event === 'voiceInvite')!;
    assert.equal(invite.audience, 'bots');
    assert.equal(invite.data.discordUserID, undefined);
    assert.match(invite.data.url, /^https:\/\/solar\.example\/vocal\/disc\?e=\d+&t=[a-f0-9]{64}$/);
    assert.equal(res.json().link, invite.data.url);
});

test('widget: a voice token only for the visitor\'s own voice ticket', async () => {
    const post = async (session: string | null) => (await (await setup({session})).app.inject({method: 'POST', url: '/v1/widget/voice'}));
    assert.equal((await post(null)).statusCode, 401);
    assert.equal((await post('web')).statusCode, 409, 'not a voice ticket yet');
    const ok = await post('live');
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().token.channelId, 'live');
});

test('public link check: valid only while the voice ticket is in progress', async () => {
    const s = await setup();
    const token = issueVoiceToken(SECRET, 'live', NOW);
    const check = async (q: string) => (await s.app.inject(`/v1/voice/link?${q}`)).json();
    assert.equal((await check(`c=live&e=${token.exp}&t=${token.t}`)).valid, true);
    assert.equal((await check(`c=web&e=${token.exp}&t=${token.t}`)).valid, false);
    s.db.live.statusName = 'closed';
    assert.deepEqual(await check(`c=live&e=${token.exp}&t=${token.t}`), {valid: false, ended: true});
});

// ---- who may join a voice room ----

function voiceDeps(over: Partial<InternalVoiceDeps> = {}): InternalVoiceDeps {
    return {
        isInternal: () => true,
        findUser: async (id) => (id === 'ghost' ? null : {id, name: id, displayUsername: null, banned: id === 'banned'}),
        getPermissions: async (id) => (id === 'rbe' ? ['tickets.read_all', 'tickets.send_message_all'] : ['tickets.launch_voice', 'tickets.send_message']),
        canWrite: async (id, c) => c === 'live' && id === 'vol',
        // Tests pass no session id unless they check a closed one
        isSessionActive: async (sid) => sid !== 'signed-out',
        isPermanenceChannel: async (c) => c === 'perm',
        findTicket: async (c) => tickets()[c] ?? null,
        canListenIn: async (id) => id === 'rbe',
        findInterview: async (c) => c === 'slot' ? {
            startsAt: new Date(NOW + 10 * 60_000), durationMin: 30, applicationId: 'app', withdrawn: false, firstName: 'Léa', responsableIds: ['vol'],
        } : null,
        secret: () => SECRET,
        now: () => NOW,
        ...over,
    };
}

test('voice rooms: every member joins the permanence room, not a ticket room', async () => {
    const deps = voiceDeps();
    assert.equal((await authorizeVoice(deps, {room: {type: 'permanence', channelId: 'perm'}, userId: 'anyone'})).allowed, true);
    assert.equal((await authorizeVoice(deps, {room: {type: 'permanence', channelId: 'live'}, userId: 'anyone'})).allowed, false);
    assert.equal((await authorizeVoice(deps, {room: {type: 'permanence', channelId: 'perm'}, userId: 'banned'})).allowed, false);
    assert.equal((await authorizeVoice(deps, {room: {type: 'permanence', channelId: 'perm'}, token: issueVoiceToken(SECRET, 'perm', NOW)})).allowed, false);
});

test('voice rooms: every member joins the volunteers\' chat voice channel, never a visitor', async () => {
    const deps = voiceDeps();
    const room = {type: 'permanence', channelId: 'benevoles'};
    assert.deepEqual(await authorizeVoice(deps, {room, userId: 'anyone'}), {allowed: true, role: 'volunteer', userId: 'anyone', name: 'anyone'});
    assert.equal((await authorizeVoice(deps, {room, userId: 'banned'})).allowed, false);
    assert.equal((await authorizeVoice(deps, {room, userId: 'vol', sid: 'signed-out'})).allowed, false);
    assert.equal((await authorizeVoice(deps, {room, token: issueVoiceToken(SECRET, 'benevoles', NOW)})).allowed, false);
    // Only as a group room: no one-to-one call there
    assert.equal((await authorizeVoice(deps, {room: {type: 'ticket', channelId: 'benevoles'}, userId: 'vol'})).allowed, false);
});

test('voice rooms: a call in a private conversation is for its two members only', async () => {
    const deps = voiceDeps({canWrite: async (id, c) => c === 'dm-ab' && (id === 'vol' || id === 'other')});
    const room = {type: 'direct', channelId: 'dm-ab'};
    assert.deepEqual(await authorizeVoice(deps, {room, userId: 'other'}), {allowed: true, role: 'volunteer', userId: 'other', name: 'other'});
    assert.equal((await authorizeVoice(deps, {room, userId: 'rbe'})).allowed, false);
    assert.equal((await authorizeVoice(deps, {room, userId: 'vol', sid: 'signed-out'})).allowed, false);
    assert.equal((await authorizeVoice(deps, {room, token: issueVoiceToken(SECRET, 'dm-ab', NOW)})).allowed, false);
    // Only on a private conversation's channel
    const anywhere = voiceDeps({canWrite: async () => true});
    assert.equal((await authorizeVoice(anywhere, {room: {type: 'direct', channelId: 'live'}, userId: 'vol'})).allowed, false);
});

test('voice rooms: a volunteer who signed out since connecting joins nothing (#276)', async () => {
    const grant = await authorizeVoice(voiceDeps(), {room: {type: 'permanence', channelId: 'perm'}, userId: 'vol', sid: 'signed-out'});
    assert.deepEqual(grant, {allowed: false, reason: 'session_ended'});
});

test('voice rooms: a ticket call is the handling volunteer and the token holder only', async () => {
    const deps = voiceDeps();
    const room = {type: 'ticket', channelId: 'live'};
    const vol = await authorizeVoice(deps, {room, userId: 'vol'});
    assert.deepEqual(vol, {allowed: true, role: 'volunteer', userId: 'vol', name: 'vol'});
    // A supervisor without launch_voice sees the state but does not join
    assert.equal((await authorizeVoice(deps, {room, userId: 'rbe'})).allowed, false);
    assert.equal((await authorizeVoice(deps, {room, userId: 'other'})).allowed, false);
    const visitor = await authorizeVoice(deps, {room, token: issueVoiceToken(SECRET, 'live', NOW)});
    assert.deepEqual(visitor, {allowed: true, role: 'visitor', userId: null, name: 'Visiteur'});
    assert.equal((await authorizeVoice(deps, {room, token: issueVoiceToken(SECRET, 'web', NOW)})).allowed, false);
    // Not (or no longer) a voice ticket in progress
    assert.equal((await authorizeVoice(deps, {room: {type: 'ticket', channelId: 'web'}, userId: 'vol'})).allowed, false);
    assert.equal((await authorizeVoice(deps, {room: {type: 'ticket', channelId: '../x'}, userId: 'vol'})).allowed, false);
    assert.equal((await authorizeVoice(deps, {room})).allowed, false);
});

test('voice status: permanence rooms for all, ticket calls for the active manager and the assigned volunteer', async () => {
    const rooms = async (as: string, perms: string[]) =>
        ((await (await setup({as, perms})).app.inject('/v1/voice/status')).json().rooms as {channelId: string}[]).map(r => r.channelId);
    assert.deepEqual(await rooms('rbe', ['tickets.attribute', 'tickets.read_all']), ['perm', 'live', 'other']);
    // #333: reading every écoute through a role alone shows no call
    assert.deepEqual(await rooms('board', ['admin.sudo']), ['perm']);
    assert.deepEqual(await rooms('ref', ['tickets.attribute', 'tickets.read_all']), ['perm']);
    // A call in a private conversation: its two members only, never the managers
    assert.deepEqual(await rooms('vol', ['tickets.send_message']), ['perm', 'live', 'dm-ab']);
    assert.deepEqual(await rooms('other', []), ['perm', 'dm-ab']);
    assert.deepEqual(await rooms('someone', []), ['perm']);
    assert.equal((await (await setup({as: null})).app.inject('/v1/voice/status')).statusCode, 401);
});

test('end voice: the volunteer handling the écoute ends the call, the widget is told', async () => {
    const end = async (s: Awaited<ReturnType<typeof setup>>, channelId: string) =>
        (await s.app.inject({method: 'POST', url: '/v1/voice/tickets/end', payload: {channelId}})).statusCode;
    assert.equal(await end(await setup({as: null}), 'live'), 401);
    assert.equal(await end(await setup({perms: []}), 'live'), 403);
    assert.equal(await end(await setup({write: false}), 'live'), 403);
    const s = await setup();
    assert.equal(await end(s, 'live'), 200);
    assert.equal(s.db.live.voice, false);
    assert.deepEqual(s.sent.at(-1), {channelId: 'live', event: 'ticketVoice', data: {channelId: 'live', voice: false}});
});

// ---- support: listening in at the volunteer's request ----

test('support: the volunteer in the call asks; the team following the écoute and those who may come are told, never the widget', async () => {
    const s = await setup();
    const ask = (payload: unknown) => s.app.inject({method: 'POST', url: '/v1/voice/tickets/support', payload});
    assert.equal((await ask({channelId: 'live'})).statusCode, 400, 'requested: true or false');
    assert.equal((await ask({channelId: 'web', requested: true})).statusCode, 409, 'not a call');
    const res = await ask({channelId: 'live', requested: true});
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().alerted, 2);
    assert.ok(s.db.live.voiceSupportAt instanceof Date);
    const team = s.sent.find(e => e.event === 'ticketVoiceSupport')!;
    assert.equal(team.audience, 'staff', "never the person's widget");
    assert.deepEqual(s.sent.filter(e => e.event === 'voiceSupportRequest').map(e => [e.channelId, e.data.volunteerName, e.data.requested]),
        [['user:rbe', 'Vol', true], ['user:resp', 'Vol', true]]);
    assert.deepEqual(s.sent.find(e => e.event === 'push')!.data, ['rbe', 'resp']);

    // Withdrawn: whoever listens in leaves, the alerts go away
    s.sent.length = 0;
    assert.equal((await ask({channelId: 'live', requested: false})).statusCode, 200);
    assert.equal(s.db.live.voiceSupportAt, null);
    assert.deepEqual(s.sent.map(e => [e.event, e.audience ?? null]), [
        ['supportEnded', null], ['ticketVoiceSupport', 'staff'], ['voiceSupportRequest', null], ['voiceSupportRequest', null],
    ]);
});

test('support: only the volunteer handling the call asks for it', async () => {
    const post = async (s: Awaited<ReturnType<typeof setup>>) =>
        (await s.app.inject({method: 'POST', url: '/v1/voice/tickets/support', payload: {channelId: 'live', requested: true}})).statusCode;
    assert.equal(await post(await setup({as: null})), 401);
    assert.equal(await post(await setup({perms: ['tickets.send_message']})), 403);
    assert.equal(await post(await setup({write: false})), 403);
});

test('support: the calls asking for it, for those who may listen in only', async () => {
    const s = await setup({as: 'rbe'});
    s.db.live.voiceSupportAt = new Date(NOW);
    assert.deepEqual((await s.app.inject('/v1/voice/support')).json().requests.map((r: any) => r.channelId), ['live']);
    const other = await setup({as: 'vol'});
    other.db.live.voiceSupportAt = new Date(NOW);
    assert.deepEqual((await other.app.inject('/v1/voice/support')).json(), {requests: []});
});

test('support: listening in on a call only while the volunteer asks, and only for those who may', async () => {
    const asked = {...tickets().live, voiceSupportAt: new Date(NOW)};
    const deps = voiceDeps({findTicket: async (c) => (c === 'live' ? asked : null)});
    const room = {type: 'ticket', channelId: 'live'};
    assert.deepEqual(await authorizeVoice(deps, {room, userId: 'rbe', support: true}), {allowed: true, role: 'support', userId: 'rbe', name: 'rbe'});
    // Without asking to listen in, a manager still cannot join the one-to-one call
    assert.equal((await authorizeVoice(deps, {room, userId: 'rbe'})).allowed, false);
    assert.deepEqual(await authorizeVoice(deps, {room, userId: 'other', support: true}), {allowed: false, reason: 'forbidden'});
    assert.deepEqual(await authorizeVoice(voiceDeps(), {room, userId: 'rbe', support: true}), {allowed: false, reason: 'no_support_request'});
    // Listening in is for members: never with a visitor's token
    assert.deepEqual(await authorizeVoice(deps, {room, token: issueVoiceToken(SECRET, 'live', NOW), support: true}), {allowed: false, reason: 'forbidden'});
});

test('interview rooms: its recruiters and the person who booked it, around its time only', async () => {
    const room = {type: 'interview', channelId: 'slot'};
    const recruiter = voiceDeps({getPermissions: async (id) => id === 'boss' ? ['recruitments.manage'] : ['recruitments.review']});
    assert.deepEqual(await authorizeVoice(recruiter, {room, userId: 'vol'}), {allowed: true, role: 'volunteer', userId: 'vol', name: 'vol'});
    assert.equal((await authorizeVoice(recruiter, {room, userId: 'boss'})).allowed, true, 'manages every recruitment');
    assert.equal((await authorizeVoice(recruiter, {room, userId: 'other'})).allowed, false, 'reviews another recruitment');
    assert.equal((await authorizeVoice(voiceDeps(), {room, userId: 'vol'})).allowed, false, 'no recruitment permission');
    assert.equal((await authorizeVoice(recruiter, {room, userId: 'vol', support: true})).allowed, false);

    assert.deepEqual(await authorizeVoice(recruiter, {room, token: issueVoiceToken(SECRET, 'slot', NOW)}), {allowed: true, role: 'visitor', userId: null, name: 'Léa'});
    assert.equal((await authorizeVoice(recruiter, {room, token: issueVoiceToken(SECRET, 'other', NOW)})).allowed, false, 'another slot');
    assert.equal((await authorizeVoice(recruiter, {room: {type: 'interview', channelId: 'nope'}, token: issueVoiceToken(SECRET, 'nope', NOW)})).allowed, false);

    // Too early, withdrawn
    const early = voiceDeps({getPermissions: async () => ['recruitments.manage'], findInterview: async () => ({
        startsAt: new Date(NOW + 3600_000), durationMin: 30, applicationId: 'app', withdrawn: false, firstName: 'Léa', responsableIds: [],
    })});
    assert.deepEqual(await authorizeVoice(early, {room, userId: 'vol'}), {allowed: false, reason: 'no_voice_call'});
    const withdrawn = voiceDeps({findInterview: async () => ({
        startsAt: new Date(NOW), durationMin: 30, applicationId: 'app', withdrawn: true, firstName: 'Léa', responsableIds: [],
    })});
    assert.deepEqual(await authorizeVoice(withdrawn, {room, token: issueVoiceToken(SECRET, 'slot', NOW)}), {allowed: false, reason: 'no_voice_call'});
});
