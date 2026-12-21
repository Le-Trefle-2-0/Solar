import {after, before, test} from 'node:test';
import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import {io as connect, type Socket as ClientSocket} from 'socket.io-client';
import {createVoiceServer, MAX_JOINS_PER_MINUTE, MAX_SUPPORT_PEERS, type Grant, type RoomState, type RouterLike} from './server.js';

// ---- a fake mediasoup: enough to exercise signalling and rules ----
let seq = 0;
function fakeRouter(): RouterLike {
    return {
        rtpCapabilities: {codecs: [{mimeType: 'audio/opus'}]},
        canConsume: () => true,
        createWebRtcTransport: async () => {
            const id = `t${++seq}`;
            return {
                id, iceParameters: {}, iceCandidates: [], dtlsParameters: {},
                connect: async () => undefined,
                produce: async () => ({id: `p${++seq}`, paused: false, pause: async () => undefined, resume: async () => undefined, close: () => undefined}),
                consume: async () => ({
                    id: `c${++seq}`, kind: 'audio', rtpParameters: {}, type: 'simple', producerPaused: false,
                    resume: async () => undefined, close: () => undefined, on: () => undefined,
                }),
                close: () => undefined,
            };
        },
        close: () => undefined,
    };
}

// Visitor tokens shaped as the API issues them; the fake API accepts GOOD's signature only
const GOOD = 'a'.repeat(64);
const BAD = 'b'.repeat(64);
const token = (t: string, channelId = 'live') => ({channelId, exp: Date.now() + 30 * 60_000, t});

// Fake API: "perm" is a permanence channel, "live" a voice ticket handled by "vol", "dm-ab" a
// private conversation (c is let in too, to check the room holds two).
const authorize = async ({room, userId, token, support}: {room: {type: string; channelId: string}; userId?: string; token?: unknown; support?: true}): Promise<Grant> => {
    // "boss" may listen in on "live" (the volunteer asked for support), as "Paul"
    if (support) return userId === 'boss' && room.channelId === 'live' ? {allowed: true, role: 'support', userId, name: 'Paul'} : {allowed: false, reason: 'forbidden'};
    if (room.type === 'direct') {
        return userId && room.channelId === 'dm-ab' && ['a', 'b', 'c'].includes(userId) ? {allowed: true, role: 'volunteer', userId, name: userId} : {allowed: false, reason: 'forbidden'};
    }
    if (room.type === 'permanence') {
        return userId && room.channelId === 'perm' ? {allowed: true, role: 'volunteer', userId, name: userId} : {allowed: false, reason: 'forbidden'};
    }
    if (room.channelId !== 'live') return {allowed: false, reason: 'no_voice_call'};
    if (userId === 'vol' || userId === 'vol2') return {allowed: true, role: 'volunteer', userId, name: userId};
    if (!userId && (token as {t?: string})?.t === GOOD) return {allowed: true, role: 'visitor', userId: null, name: 'Visiteur'};
    return {allowed: false, reason: 'forbidden'};
};

const states: RoomState[] = [];
let base = '';
let stop: () => Promise<void>;

before(async () => {
    const {httpServer, io} = createVoiceServer({
        verifyJwt: async (t) => (t.startsWith('jwt-') ? {sub: t.slice(4)} : null),
        authorize: authorize as any,
        createRouter: async () => fakeRouter(),
        publishState: async (s) => {
            states.push(s);
        },
        internalSecret: 'internal',
        log: {log: () => undefined, warn: () => undefined, error: () => undefined},
    });
    await new Promise<void>(r => httpServer.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
    stop = () => new Promise(r => {
        io.close();
        httpServer.close(() => r());
    });
});
after(async () => stop());

const sockets: ClientSocket[] = [];
after(() => sockets.forEach(s => s.disconnect()));

function client(auth: Record<string, unknown>) {
    return new Promise<ClientSocket>((resolve, reject) => {
        const s = connect(base, {auth, transports: ['websocket'], forceNew: true, reconnection: false});
        sockets.push(s);
        s.once('connect', () => resolve(s));
        s.once('connect_error', reject);
    });
}
const ask = <T = any>(s: ClientSocket, event: string, payload?: unknown) => new Promise<T>(r => s.emit(event, payload, (v: T) => r(v)));
const tick = () => new Promise(r => setTimeout(r, 60));

test('voice: every member can join the permanence room and sees the others by name', async () => {
    const a = await client({jwt: 'jwt-alice'});
    const b = await client({jwt: 'jwt-bob'});
    const joined = new Promise<any>(r => a.once('peerJoined', r));
    const ra = await ask(a, 'join', {room: {type: 'permanence', channelId: 'perm'}});
    assert.ok(ra.rtpCapabilities);
    const rb = await ask(b, 'join', {room: {type: 'permanence', channelId: 'perm'}});
    assert.deepEqual(rb.peers.map((p: any) => p.name), ['alice']);
    assert.equal((await joined).name, 'bob');
    await tick();
    const last = states.filter(s => s.channelId === 'perm').at(-1) as Extract<RoomState, {type: 'permanence'}>;
    assert.deepEqual(last.participants.map(p => p.name).sort(), ['alice', 'bob']);
    a.disconnect();
    b.disconnect();
});

test('voice: a ticket call is one volunteer and one visitor, who only see aliases', async () => {
    const vol = await client({jwt: 'jwt-vol'});
    const visitor = await client({voiceToken: token(GOOD)});
    const vol2 = await client({jwt: 'jwt-vol2'});
    const rv = await ask(vol, 'join', {room: {type: 'ticket', channelId: 'live'}});
    assert.deepEqual(rv.peers, []);
    const rvis = await ask(visitor, 'join', {room: {type: 'ticket', channelId: 'live'}});
    assert.deepEqual(rvis.peers.map((p: any) => p.name), ['Bénévole Écoutant'], 'the visitor never sees the volunteer\'s name');
    // A second volunteer (e.g. the supervisor) cannot join a one-to-one call
    assert.deepEqual(await ask(vol2, 'join', {room: {type: 'ticket', channelId: 'live'}}), {error: 'room_full'});
    await tick();
    const last = states.filter(s => s.channelId === 'live').at(-1);
    assert.deepEqual(last, {type: 'ticket', channelId: 'live', volunteer: true, visitor: true, support: 0});
    vol.disconnect();
    await tick();
    assert.deepEqual(states.filter(s => s.channelId === 'live').at(-1), {type: 'ticket', channelId: 'live', volunteer: false, visitor: true, support: 0});
    visitor.disconnect();
    vol2.disconnect();
});

test('voice: refused joins, and visitors never enter a permanence room', async () => {
    const visitor = await client({voiceToken: token(BAD)});
    assert.deepEqual(await ask(visitor, 'join', {room: {type: 'ticket', channelId: 'live'}}), {error: 'forbidden'});
    assert.deepEqual(await ask(visitor, 'join', {room: {type: 'permanence', channelId: 'perm'}}), {error: 'forbidden'});
    const vol = await client({jwt: 'jwt-vol'});
    assert.deepEqual(await ask(vol, 'join', {room: {type: 'ticket', channelId: 'other'}}), {error: 'no_voice_call'});
    assert.deepEqual(await ask(vol, 'join', {room: {type: 'video', channelId: 'perm'}}), {error: 'invalid_room'});
    await assert.rejects(client({jwt: 'nope'}));
    visitor.disconnect();
    vol.disconnect();
});

test('voice: audio only, one producer, consume only within the room', async () => {
    const a = await client({jwt: 'jwt-ann'});
    const b = await client({jwt: 'jwt-ben'});
    await ask(a, 'join', {room: {type: 'permanence', channelId: 'perm'}});
    await ask(b, 'join', {room: {type: 'permanence', channelId: 'perm'}});
    const send = await ask(a, 'createTransport', {direction: 'send'});
    assert.deepEqual(await ask(a, 'produce', {transportId: send.id, kind: 'video', rtpParameters: {}}), {error: 'audio_only'});
    const newProducer = new Promise<any>(r => b.once('newProducer', r));
    const produced = await ask(a, 'produce', {transportId: send.id, kind: 'audio', rtpParameters: {}});
    assert.ok(produced.id);
    assert.deepEqual(await ask(a, 'produce', {transportId: send.id, kind: 'audio', rtpParameters: {}}), {error: 'already_producing'});
    assert.equal((await newProducer).producerId, produced.id);
    const recv = await ask(b, 'createTransport', {direction: 'recv'});
    const consumed = await ask(b, 'consume', {transportId: recv.id, producerId: produced.id, rtpCapabilities: {}});
    assert.equal(consumed.producerId, produced.id);
    // Cannot consume oneself, nor an unknown producer
    assert.deepEqual(await ask(a, 'consume', {transportId: send.id, producerId: produced.id, rtpCapabilities: {}}), {error: 'unknown_producer'});
    assert.deepEqual(await ask(b, 'consume', {transportId: recv.id, producerId: 'p-unknown', rtpCapabilities: {}}), {error: 'unknown_producer'});
    // Mute is shared with the room
    const muted = new Promise<any>(r => b.once('peerMuted', r));
    assert.deepEqual(await ask(a, 'setMuted', {muted: true}), {ok: true});
    assert.equal((await muted).muted, true);
    a.disconnect();
    b.disconnect();
});

test('voice: malformed events and requests do not break the service', async () => {
    const s = await client({jwt: 'jwt-zed'});
    s.emit('join', null, 'not-a-function');
    s.emit('consume', {transportId: {}}, () => undefined);
    s.emit('setMuted', 'yes');
    assert.deepEqual(await ask(s, 'createTransport'), {error: 'not_in_room'});
    assert.equal((await fetch(`${base}/health`)).status, 200);
    assert.equal((await fetch(`${base}/internal/status`)).status, 401);
    const status = await fetch(`${base}/internal/status`, {headers: {authorization: 'Bearer internal'}});
    assert.equal(status.status, 200);
    assert.ok(Array.isArray((await status.json()).rooms));
    s.disconnect();
});

test('voice: the API can close a room, which disconnects everyone in it', async () => {
    const vol = await client({jwt: 'jwt-vol'});
    const visitor = await client({voiceToken: token(GOOD)});
    await ask(vol, 'join', {room: {type: 'ticket', channelId: 'live'}});
    await ask(visitor, 'join', {room: {type: 'ticket', channelId: 'live'}});
    const closed = new Promise(r => visitor.once('roomClosed', r));
    const close = (secret: string, body: object) => fetch(`${base}/internal/rooms/close`, {
        method: 'POST', headers: {authorization: `Bearer ${secret}`, 'content-type': 'application/json'}, body: JSON.stringify(body),
    });
    assert.equal((await close('wrong', {type: 'ticket', channelId: 'live'})).status, 401);
    assert.equal((await close('internal', {type: 'ticket', channelId: '../x'})).status, 400);
    const res = await close('internal', {type: 'ticket', channelId: 'live'});
    assert.deepEqual(await res.json(), {closed: true});
    await closed;
    await tick();
    assert.equal(visitor.connected, false);
    assert.equal(vol.connected, false);
    assert.deepEqual(states.filter(s => s.channelId === 'live').at(-1), {type: 'ticket', channelId: 'live', volunteer: false, visitor: false, support: 0});
});

test('voice: a closed account leaves every call, the others stay', async () => {
    const vol = await client({jwt: 'jwt-vol'});
    const visitor = await client({voiceToken: token(GOOD)});
    await ask(vol, 'join', {room: {type: 'ticket', channelId: 'live'}});
    await ask(visitor, 'join', {room: {type: 'ticket', channelId: 'live'}});
    const disconnect = (secret: string, body: object) => fetch(`${base}/internal/users/disconnect`, {
        method: 'POST', headers: {authorization: `Bearer ${secret}`, 'content-type': 'application/json'}, body: JSON.stringify(body),
    });
    assert.equal((await disconnect('wrong', {userId: 'vol'})).status, 401);
    assert.equal((await disconnect('internal', {userId: {}})).status, 400);
    assert.deepEqual(await (await disconnect('internal', {userId: 'vol'})).json(), {disconnected: 1});
    await tick();
    assert.equal(vol.connected, false);
    assert.equal(visitor.connected, true);
    visitor.disconnect();
});

test('voice: malformed or expired visitor tokens are refused at connection', async () => {
    await assert.rejects(client({voiceToken: {}}));
    await assert.rejects(client({voiceToken: {channelId: 'live', exp: Date.now() + 60_000, t: 'short'}}));
    await assert.rejects(client({voiceToken: {channelId: 'live', exp: Date.now() - 1, t: GOOD}}));
    await assert.rejects(client({voiceToken: {channelId: '../x', exp: Date.now() + 60_000, t: GOOD}}));
});

test('voice: joins are limited per connection, so the API is not asked in a loop', async () => {
    const visitor = await client({voiceToken: token(BAD)});
    const answers = [];
    for (let i = 0; i <= MAX_JOINS_PER_MINUTE; i++) answers.push(await ask(visitor, 'join', {room: {type: 'ticket', channelId: 'live'}}));
    assert.deepEqual(answers.at(-1), {error: 'rate_limited'});
    assert.equal(answers.filter(a => (a as {error?: string}).error === 'rate_limited').length, 1);
});

test('voice: a private conversation call holds its two members, its state goes to that conversation', async () => {
    const a = await client({jwt: 'jwt-a'});
    const b = await client({jwt: 'jwt-b'});
    const c = await client({jwt: 'jwt-c'});
    assert.deepEqual(await ask(a, 'join', {room: {type: 'direct', channelId: 'other'}}), {error: 'forbidden'});
    assert.ok(!(await ask(a, 'join', {room: {type: 'direct', channelId: 'dm-ab'}})).error);
    assert.ok(!(await ask(b, 'join', {room: {type: 'direct', channelId: 'dm-ab'}})).error);
    assert.deepEqual(await ask(c, 'join', {room: {type: 'direct', channelId: 'dm-ab'}}), {error: 'room_full'});
    const last = states.filter(s => s.channelId === 'dm-ab').at(-1) as Extract<RoomState, {type: 'direct'}>;
    assert.equal(last.type, 'direct');
    assert.deepEqual(last.participants.map(p => p.name).sort(), ['a', 'b']);
    a.disconnect();
    b.disconnect();
    c.disconnect();
});

test('voice: support listens in without a microphone; the volunteer sees them, the visitor never learns of them', async () => {
    const vol = await client({jwt: 'jwt-vol'});
    const visitor = await client({voiceToken: token(GOOD)});
    await ask(vol, 'join', {room: {type: 'ticket', channelId: 'live'}});
    await ask(visitor, 'join', {room: {type: 'ticket', channelId: 'live'}});
    const toVisitor: string[] = [];
    for (const e of ['peerJoined', 'peerLeft', 'peerMuted', 'supportEnded']) visitor.on(e, () => toVisitor.push(e));
    const volSaw = new Promise<any>(r => vol.once('peerJoined', r));

    // Only with the API's say-so, and only as support
    const other = await client({jwt: 'jwt-vol2'});
    assert.deepEqual(await ask(other, 'join', {room: {type: 'ticket', channelId: 'live'}, support: true}), {error: 'forbidden'});
    const guest = await client({voiceToken: token(GOOD)});
    assert.deepEqual(await ask(guest, 'join', {room: {type: 'ticket', channelId: 'live'}, support: true}), {error: 'forbidden'});

    const boss = await client({jwt: 'jwt-boss'});
    const joined = await ask(boss, 'join', {room: {type: 'ticket', channelId: 'live'}, support: true});
    assert.equal(joined.self.role, 'support');
    // The supporter hears both: the volunteer by name, the person by alias
    assert.deepEqual(joined.peers.map((p: any) => p.name).sort(), ['Visiteur', 'vol']);
    const seen = await volSaw;
    assert.equal(seen.name, 'Paul');
    assert.equal(seen.support, true);

    // Never a microphone
    const t = await ask(boss, 'createTransport', {direction: 'send'});
    assert.deepEqual(await ask(boss, 'produce', {transportId: t.id, kind: 'audio', rtpParameters: {}}), {error: 'listen_only'});
    assert.deepEqual(await ask(boss, 'setMuted', {muted: false}), {error: 'listen_only'});
    await tick();
    assert.deepEqual(states.filter(s => s.channelId === 'live').at(-1), {type: 'ticket', channelId: 'live', volunteer: true, visitor: true, support: 1});

    // A visitor arriving later is not told either
    visitor.disconnect();
    await tick();
    const visitor2 = await client({voiceToken: token(GOOD)});
    const r2 = await ask(visitor2, 'join', {room: {type: 'ticket', channelId: 'live'}});
    assert.deepEqual(r2.peers.map((p: any) => p.name), ['Bénévole Écoutant']);
    assert.ok(r2.peers.every((p: any) => !('support' in p)));
    assert.deepEqual(toVisitor, []);

    // The volunteer withdraws the request: the supporter is let out, the call goes on
    const ended = new Promise(r => boss.once('supportEnded', r));
    const visitor2Events: string[] = [];
    for (const e of ['peerLeft', 'supportEnded']) visitor2.on(e, () => visitor2Events.push(e));
    const res = await fetch(`${base}/internal/rooms/support/end`, {
        method: 'POST', headers: {authorization: 'Bearer internal'}, body: JSON.stringify({channelId: 'live'}),
    });
    assert.deepEqual(await res.json(), {left: 1});
    await ended;
    await tick();
    assert.deepEqual(visitor2Events, []);
    assert.deepEqual(states.filter(s => s.channelId === 'live').at(-1), {type: 'ticket', channelId: 'live', volunteer: true, visitor: true, support: 0});
    assert.equal((await fetch(`${base}/internal/rooms/support/end`, {method: 'POST', body: '{}'})).status, 401);
    assert.ok(MAX_SUPPORT_PEERS >= 1);
    for (const s of [vol, visitor2, other, guest, boss]) s.disconnect();
    await tick();
});

test('video: a camera only in an interview, turned off for everyone', async () => {
    const vol = await client({jwt: 'jwt-vol'});
    const visitor = await client({voiceToken: token(GOOD)});
    await ask(vol, 'join', {room: {type: 'interview', channelId: 'live'}});
    await ask(visitor, 'join', {room: {type: 'interview', channelId: 'live'}});
    const send = await ask(vol, 'createTransport', {direction: 'send'});
    const announced = new Promise<any>(r => visitor.once('newProducer', r));
    const camera = await ask(vol, 'produce', {transportId: send.id, kind: 'video', rtpParameters: {}});
    assert.ok(camera.id);
    assert.equal((await announced).kind, 'video');
    assert.deepEqual(await ask(vol, 'produce', {transportId: send.id, kind: 'video', rtpParameters: {}}), {error: 'already_producing'});
    // The microphone still goes alongside
    assert.ok((await ask(vol, 'produce', {transportId: send.id, kind: 'audio', rtpParameters: {}})).id);
    const recv = await ask(visitor, 'createTransport', {direction: 'recv'});
    assert.equal((await ask(visitor, 'consume', {transportId: recv.id, producerId: camera.id, rtpCapabilities: {}})).producerId, camera.id);
    const off = new Promise<any>(r => visitor.once('peerVideo', r));
    assert.deepEqual(await ask(vol, 'closeVideo', {}), {ok: true});
    assert.equal((await off).on, false);
    assert.deepEqual(await ask(visitor, 'consume', {transportId: recv.id, producerId: camera.id, rtpCapabilities: {}}), {error: 'unknown_producer'});
    vol.disconnect();
    visitor.disconnect();
});
