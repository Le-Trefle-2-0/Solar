import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {registerDirectCallRoutes, type DirectCallDeps} from './directCall.js';

async function setup(as: string | null = 'alice', clock = {t: 1_000}) {
    const sent: {userId: string; data: any}[] = [];
    const pushed: string[] = [];
    const closed: string[] = [];
    const deps: DirectCallDeps = {
        authenticate: async () => as,
        findParticipants: async (c) => (c === 'dm-ab' ? ['alice', 'bob'] : []),
        findUser: async (id) => ({id, name: id, displayUsername: id === 'alice' ? 'Alice' : null, image: null}),
        notify: async (userId, data) => {
            sent.push({userId, data});
        },
        push: (recipientId) => {
            pushed.push(recipientId);
        },
        closeRoom: async (c) => {
            closed.push(c);
        },
    };
    const app = Fastify();
    await registerDirectCallRoutes(app, deps, () => clock.t);
    const call = async (payload: object) => app.inject({method: 'POST', url: '/v1/voice/direct', payload});
    const ringingFor = async (who: string) => {
        as = who;
        return (await app.inject('/v1/voice/direct/ringing')).json().calls.map((c: any) => c.from.id);
    };
    const actAs = (who: string) => {
        as = who;
    };
    return {call, sent, pushed, closed, ringingFor, actAs};
}

test('direct call: only the conversation\'s members ring, both are told, the one called gets a notice', async () => {
    assert.equal((await (await setup(null)).call({channelId: 'dm-ab', state: 'ringing'})).statusCode, 401);
    assert.equal((await (await setup('carol')).call({channelId: 'dm-ab', state: 'ringing'})).statusCode, 403);
    const s = await setup();
    assert.equal((await s.call({channelId: 'live', state: 'ringing'})).statusCode, 400);
    assert.equal((await s.call({channelId: 'dm-ab', state: 'shout'})).statusCode, 400);
    assert.equal((await s.call({channelId: 'dm-ab', state: 'ringing'})).statusCode, 200);
    assert.deepEqual(s.sent.map(e => e.userId).sort(), ['alice', 'bob']);
    assert.deepEqual(s.sent[0].data.from, {id: 'alice', name: 'Alice', image: null});
    assert.equal(s.sent[0].data.state, 'ringing');
    assert.deepEqual(s.pushed, ['bob']);
    assert.deepEqual(s.closed, []);
});

test('direct call: answering does not notify the phone again, hanging up closes the room for both', async () => {
    const s = await setup('bob');
    assert.equal((await s.call({channelId: 'dm-ab', state: 'answered'})).statusCode, 200);
    assert.deepEqual(s.pushed, []);
    assert.equal((await s.call({channelId: 'dm-ab', state: 'ended'})).statusCode, 200);
    assert.deepEqual(s.closed, ['dm-ab']);
});

test('direct call: a page opened while it rings finds the call, until answered or too old', async () => {
    const clock = {t: 1_000};
    const s = await setup('alice', clock);
    await s.call({channelId: 'dm-ab', state: 'ringing'});
    assert.deepEqual(await s.ringingFor('bob'), ['alice']);
    assert.deepEqual(await s.ringingFor('alice'), [], 'not for the caller');
    s.actAs('bob');
    await s.call({channelId: 'dm-ab', state: 'declined'});
    assert.deepEqual(await s.ringingFor('bob'), []);
    s.actAs('alice');
    await s.call({channelId: 'dm-ab', state: 'ringing'});
    clock.t += 60_000;
    assert.deepEqual(await s.ringingFor('bob'), []);
});
