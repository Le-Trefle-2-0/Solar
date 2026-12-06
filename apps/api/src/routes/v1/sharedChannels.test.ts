import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {countMentions, latestAuthor, registerSharedChannelsRoutes, type LatestMessage, type SharedChannelsDeps} from './sharedChannels.js';

const at = (m: number) => new Date(Date.UTC(2026, 11, 6, 20, m));

const message = (over: Partial<LatestMessage>): LatestMessage => ({
    at: at(10), userId: 'other', content: 'Bonsoir', authorName: 'Léa', externalAuthor: null, ...over,
});

async function build(over: Partial<SharedChannelsDeps> = {}, me: string | null = 'me') {
    const app = Fastify();
    await registerSharedChannelsRoutes(app, {
        authenticate: async () => me,
        latest: async () => new Map([
            ['1', message({content: 'Coucou <@me>, tu viens ?'})],
            ['benevoles', message({userId: 'me', authorName: 'Moi', at: at(5)})],
            ['perm1', message({at: at(30)})],
        ]),
        lastRead: async () => new Map([['1', at(0)], ['perm1', at(40)]]),
        mentions: async () => [{channelId: '1', createdAt: at(10)}, {channelId: '1', createdAt: at(11)}, {channelId: 'perm1', createdAt: at(30)}],
        names: async () => new Map([['me', 'Camille']]),
        bridged: async () => true,
        chatPermanence: async () => ({id: 'ev1', channelID: 'perm1'}),
        ...over,
    });
    return app;
}

test('GET /v1/channels/shared: 401 without authentication', async () => {
    const res = await (await build({}, null)).inject({method: 'GET', url: '/v1/channels/shared'});
    assert.equal(res.statusCode, 401);
});

test('GET /v1/channels/shared: both shared channels, then the permanence, with unread and mentions', async () => {
    const res = await (await build()).inject({method: 'GET', url: '/v1/channels/shared'});
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.deepEqual(body.channels.map((c: {id: string}) => c.id), ['1', 'benevoles']);
    const [be, volunteers] = body.channels;
    // Someone else's message after my last read, mentions as names
    assert.equal(be.unread, true);
    assert.equal(be.mentions, 2);
    assert.equal(be.bridged, false);
    assert.deepEqual(be.latest, {author: 'Léa', preview: 'Coucou @Camille, tu viens ?', at: at(10).toISOString()});
    // My own message is never unread
    assert.equal(volunteers.unread, false);
    assert.equal(volunteers.bridged, true);
    assert.equal(volunteers.latest.author, 'Vous');
    // Read after its latest message: neither unread nor mentioned
    assert.deepEqual(body.permanence, {channelId: 'perm1', unread: false, mentions: 0});
});

test('GET /v1/channels/shared: no permanence, empty channels, no bridge', async () => {
    const res = await (await build({chatPermanence: async () => null, latest: async () => new Map(), bridged: async () => false})).inject({method: 'GET', url: '/v1/channels/shared'});
    const body = res.json();
    assert.equal(body.permanence, null);
    assert.equal(body.channels[0].latest, null);
    assert.equal(body.channels[0].unread, false);
    assert.equal(body.channels[1].bridged, false);
});

test('latest author: me, a member, someone on Discord, Solar itself', () => {
    assert.equal(latestAuthor(message({userId: 'me'}), 'me'), 'Vous');
    assert.equal(latestAuthor(message({}), 'me'), 'Léa');
    assert.equal(latestAuthor(message({userId: null, authorName: null, externalAuthor: {name: 'sam#discord'}}), 'me'), 'sam#discord');
    assert.equal(latestAuthor(message({userId: null, authorName: null, externalAuthor: {system: true}}), 'me'), null);
    assert.equal(latestAuthor(message({userId: null, authorName: null}), 'me'), 'Un membre');
});

test('mentions: only those after the last read', () => {
    const rows = [{channelId: 'a', createdAt: at(1)}, {channelId: 'a', createdAt: at(9)}, {channelId: 'b', createdAt: at(2)}];
    assert.deepEqual(countMentions(rows, new Map([['a', at(5)]])), {a: 1, b: 1});
});
