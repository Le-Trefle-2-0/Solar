import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {registerDiscordActivityRoutes, type ActivityDeps} from './discordActivity.js';
import {ActivityAuthError, envSecretFor, exchangeActivityCode, issueActivitySession, verifyActivitySession} from '../../lib/discordActivity.js';
import type {BotTicket} from './botBridge.js';

process.env.WS_GUEST_SECRET ??= 'test-guest-secret';

const USER = '123456789012345678';
const HEADER = 'x-activity-session';

function build(overrides: Partial<ActivityDeps> = {}) {
    const calls: string[] = [];
    let open: BotTicket | null = null;
    const saved: string[] = [];
    const replies: (number | null)[] = [];
    const reactions: {id: string; messageID: number; userID: string; emoji: string}[] = [];
    const deps: ActivityDeps = {
        permanence: async () => ({open: true, closesAt: '2026-12-09T22:00:00.000Z'}),
        receptionNotice: async () => '',
        findOpenTicketByUser: async (id) => (id === USER ? open : null),
        createTicket: async (discordUserId, activity) => {
            calls.push(`create:${activity}`);
            open = {ticketId: 42, channelId: 'chan42', discordUserId, createdAt: new Date(0), activity: !!activity};
            return open;
        },
        setActivityMode: async (t, activity) => {
            calls.push(`mode:${activity}`);
            open = {...t, activity};
            return open;
        },
        countWaiting: async () => 0,
        close: async () => {
            calls.push('close');
            open = null;
        },
        notify: async (_room, event) => void calls.push(`notify:${event}`),
        notifyBots: async (event) => void calls.push(`bots:${event}`),
        applicationId: async () => '1100000000000000000',
        clientSecret: async () => 'secret',
        exchange: async (code) => {
            if (code !== 'good-code-123') throw new ActivityAuthError('invalid_code');
            return {accessToken: 'access', discordUserId: USER};
        },
        messages: async () => [
            {id: 2, userId: 'vol', content: Buffer.from('Bonsoir'), createdAt: new Date(2), replyID: 1, edited: false,
                reactions: [{emoji: '❤️', userID: 'bot_x'}, {emoji: '❤️', userID: 'vol'}]},
            {id: 1, userId: null, content: Buffer.from('Salut <b>'), createdAt: new Date(1), replyID: null, edited: true, reactions: []},
        ],
        findMessage: async (id) => (id === 1 || id === 2 ? {id, channelId: 'chan42', userId: id === 2 ? 'vol' : null, discordID: null} : id === 9 ? {id, channelId: 'other', userId: null, discordID: null} : null),
        reactionsOf: async () => reactions.filter(r => r.messageID === 1),
        addReaction: async (messageID, userID, emoji) => {
            const r = {id: `r${reactions.length + 1}`, messageID, userID, emoji};
            reactions.push(r);
            return r;
        },
        removeReaction: async (id) => void reactions.splice(reactions.findIndex(r => r.id === id), 1),
        reactionAccount: async () => 'bot_x',
        markRead: async () => void calls.push('read'),
        saveMessage: async (_t, content, replyID) => {
            saved.push(content);
            replies.push(replyID);
            return {id: 10 + saved.length, createdAt: new Date(3)};
        },
        editMessage: async (id, content) => void calls.push(`edit:${id}:${content}`),
        deleteMessage: async (id) => void calls.push(`delete:${id}`),
        ticketState: async () => ({statusName: 'waiting', voice: false}),
        callLink: (channelId) => ({url: `https://solar.test/vocal/${channelId}?t=x`, expiresAt: 5}),
        ...overrides,
    };
    const app = Fastify();
    registerDiscordActivityRoutes(app, deps);
    return {app, calls, saved, replies, reactions, setOpen: (t: BotTicket | null) => { open = t; }};
}

test('session: signed Discord id, refused when altered or expired', () => {
    const session = issueActivitySession(USER, 1_000);
    assert.equal(verifyActivitySession(session, 2_000), USER);
    assert.equal(verifyActivitySession(session.replace(USER, '223456789012345678'), 2_000), null);
    assert.equal(verifyActivitySession(session, 1_000 + 13 * 3600_000), null);
    assert.equal(verifyActivitySession('nonsense'), null);
    assert.equal(verifyActivitySession(undefined), null);
});

test('code exchange: the Discord id comes from Discord, never from the page', async () => {
    const {app} = build();
    assert.equal((await app.inject({method: 'POST', url: '/v1/discord-activity/token', payload: {code: 'bad-code-123'}})).statusCode, 401);
    const res = await app.inject({method: 'POST', url: '/v1/discord-activity/token', payload: {code: 'good-code-123'}});
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().access_token, 'access');
    assert.equal(verifyActivitySession(res.json().session), USER);

    const unset = build({clientSecret: async () => null}).app;
    assert.equal((await unset.inject({method: 'POST', url: '/v1/discord-activity/token', payload: {code: 'good-code-123'}})).statusCode, 503);
});

test('the .env secret serves only its own application', () => {
    const env = {DISCORD_CLIENT_ID: '1100000000000000000', DISCORD_CLIENT_SECRET: 'login-secret'};
    assert.equal(envSecretFor('1100000000000000000', env), 'login-secret');
    assert.equal(envSecretFor('1200000000000000000', env), null);
    assert.equal(envSecretFor(null, env), null);
});

test('exchange with Discord: token, then the user it belongs to', async () => {
    const seen: string[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
        seen.push(String(url));
        if (String(url).endsWith('/oauth2/token')) {
            assert.match(String(init?.body), /grant_type=authorization_code/);
            return new Response(JSON.stringify({access_token: 'tok'}), {status: 200});
        }
        assert.equal((init?.headers as Record<string, string>).Authorization, 'Bearer tok');
        return new Response(JSON.stringify({id: USER}), {status: 200});
    }) as typeof fetch;
    assert.deepEqual(await exchangeActivityCode('c', {applicationId: '1', clientSecret: 's', fetchImpl}), {accessToken: 'tok', discordUserId: USER});
    assert.equal(seen.length, 2);
    const refused = (async () => new Response('{}', {status: 400})) as typeof fetch;
    await assert.rejects(exchangeActivityCode('c', {applicationId: '1', clientSecret: 's', fetchImpl: refused}), {code: 'invalid_code'});
});

test('routes need the session', async () => {
    const {app} = build();
    for (const [method, url] of [['GET', 'state'], ['POST', 'open'], ['GET', 'messages'], ['POST', 'close']] as const) {
        assert.equal((await app.inject({method, url: `/v1/discord-activity/${url}`})).statusCode, 401, url);
    }
});

test('opening: in the Activity, the bot told; outside a permanence: refused', async () => {
    const headers = {[HEADER]: issueActivitySession(USER)};
    const {app, calls} = build();
    const before = await app.inject({url: '/v1/discord-activity/state', headers});
    assert.equal(before.json().ticket, null);
    assert.equal(before.json().availability.open, true);

    const opened = await app.inject({method: 'POST', url: '/v1/discord-activity/open', headers});
    assert.equal(opened.statusCode, 201);
    const ticket = opened.json().ticket;
    assert.equal(ticket.reference, '00042');
    assert.equal(ticket.activity, true);
    // Realtime as a guest of its own room only
    assert.equal(ticket.realtime.channelId, 'chan42');
    assert.match(ticket.realtime.uid, /^dact_/);
    assert.deepEqual(calls, ['create:true', 'notify:updateRequest', 'notify:ticketOpened', 'bots:discordActivityOpened']);

    const closed = build({permanence: async () => ({open: false, nextOpening: null})}).app;
    const refused = await closed.inject({method: 'POST', url: '/v1/discord-activity/open', headers});
    assert.equal(refused.statusCode, 403);
    assert.equal(refused.json().error, 'permanence_closed');
});

test('an écoute still followed in private messages is taken over in the Activity, never given back', async () => {
    const headers = {[HEADER]: issueActivitySession(USER)};
    const {app, calls, setOpen} = build();
    setOpen({ticketId: 42, channelId: 'chan42', discordUserId: USER, createdAt: new Date(0), activity: false});
    const res = await app.inject({method: 'POST', url: '/v1/discord-activity/open', headers});
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().ticket.activity, true);
    assert.deepEqual(calls, ['mode:true', 'notify:discordActivityMode']);

    // No way back to private messages: Discord keeps nothing of the écoute
    assert.equal((await app.inject({method: 'POST', url: '/v1/discord-activity/private-messages', headers})).statusCode, 404);
    assert.deepEqual(calls.slice(2), []);
});

test('messages: read (then nothing left for the bot to tell), written, closing', async () => {
    const headers = {[HEADER]: issueActivitySession(USER)};
    const {app, calls, saved, setOpen} = build();
    setOpen({ticketId: 42, channelId: 'chan42', discordUserId: USER, createdAt: new Date(0), activity: true});

    const list = await app.inject({url: '/v1/discord-activity/messages', headers});
    assert.deepEqual(list.json().messages.map((m: {id: number; mine: boolean}) => [m.id, m.mine]), [[1, true], [2, false]]);
    assert.doesNotMatch(list.json().messages[0].content, /<b>/);
    assert.ok(calls.includes('read'));

    const sent = await app.inject({method: 'POST', url: '/v1/discord-activity/messages', headers, payload: {content: ' Merci '}});
    assert.equal(sent.statusCode, 201);
    assert.deepEqual(saved, ['Merci']);
    assert.ok(calls.includes('notify:message'));
    assert.equal((await app.inject({method: 'POST', url: '/v1/discord-activity/messages', headers, payload: {content: ''}})).statusCode, 400);

    assert.equal((await app.inject({method: 'POST', url: '/v1/discord-activity/close', headers})).statusCode, 200);
    assert.equal((await app.inject({method: 'POST', url: '/v1/discord-activity/messages', headers, payload: {content: 'Encore'}})).statusCode, 409);
});

test("replies and reactions: only within the écoute, the person's own reactions marked", async () => {
    const headers = {[HEADER]: issueActivitySession(USER)};
    const {app, calls, replies, reactions, setOpen} = build();
    setOpen({ticketId: 42, channelId: 'chan42', discordUserId: USER, createdAt: new Date(0), activity: true});

    const list = (await app.inject({url: '/v1/discord-activity/messages', headers})).json().messages;
    assert.equal(list[1].replyTo.id, 1);
    assert.equal(list[1].replyTo.mine, true);
    assert.doesNotMatch(list[1].replyTo.content, /<b>/);
    assert.deepEqual(list[1].reactions, [{emoji: '❤️', count: 2, mine: true}]);

    await app.inject({method: 'POST', url: '/v1/discord-activity/messages', headers, payload: {content: 'Oui', replyTo: 2}});
    // A message of another écoute is not answered
    await app.inject({method: 'POST', url: '/v1/discord-activity/messages', headers, payload: {content: 'Non', replyTo: 9}});
    assert.deepEqual(replies, [2, null]);

    const react = (messageId: number, added: boolean) =>
        app.inject({method: 'POST', url: '/v1/discord-activity/reactions', headers, payload: {messageId, emoji: '🙏', added}});
    assert.equal((await react(1, true)).statusCode, 200);
    assert.equal((await react(1, true)).statusCode, 200);
    assert.equal(reactions.length, 1);
    assert.equal((await react(9, true)).statusCode, 404);
    await react(1, false);
    assert.equal(reactions.length, 0);
    assert.ok(calls.includes('notify:reactionAdd') && calls.includes('notify:reactionRemove'));
});

test("own messages: rewritten or taken back by the person, never a volunteer's nor another écoute's", async () => {
    const headers = {[HEADER]: issueActivitySession(USER)};
    const {app, calls, setOpen} = build();
    setOpen({ticketId: 42, channelId: 'chan42', discordUserId: USER, createdAt: new Date(0), activity: true});

    const list = await app.inject({url: '/v1/discord-activity/messages', headers});
    assert.equal(list.json().messages.find((m: {id: number}) => m.id === 1).edited, true);

    const edited = await app.inject({method: 'PUT', url: '/v1/discord-activity/messages/1', headers, payload: {content: ' Autre chose '}});
    assert.equal(edited.statusCode, 200);
    assert.ok(calls.includes('edit:1:Autre chose'));
    assert.ok(calls.includes('notify:messageEdit'));
    assert.equal((await app.inject({method: 'PUT', url: '/v1/discord-activity/messages/1', headers, payload: {content: ' '}})).statusCode, 400);

    assert.equal((await app.inject({method: 'DELETE', url: '/v1/discord-activity/messages/1', headers})).statusCode, 200);
    assert.ok(calls.includes('delete:1'));
    assert.ok(calls.includes('notify:messageDelete'));

    // A volunteer's message, another écoute's, an unknown one: untouched
    for (const id of [2, 9, 77]) {
        assert.equal((await app.inject({method: 'DELETE', url: `/v1/discord-activity/messages/${id}`, headers})).statusCode, 404);
        assert.equal((await app.inject({method: 'PUT', url: `/v1/discord-activity/messages/${id}`, headers, payload: {content: 'x'}})).statusCode, 404);
    }
    assert.ok(!calls.some(c => /^(edit|delete):(2|9|77)/.test(c)));
    // Without a session, or once the écoute is over
    assert.equal((await app.inject({method: 'DELETE', url: '/v1/discord-activity/messages/1'})).statusCode, 401);
    setOpen(null);
    assert.equal((await app.inject({method: 'DELETE', url: '/v1/discord-activity/messages/1', headers})).statusCode, 409);
});

test("call: its link only while the volunteer has one going, for the person's own écoute", async () => {
    const headers = {[HEADER]: issueActivitySession(USER)};
    let voice = false;
    const {app, setOpen} = build({ticketState: async () => ({statusName: 'started', voice})});
    setOpen({ticketId: 42, channelId: 'chan42', discordUserId: USER, createdAt: new Date(0), activity: true});
    const none = await app.inject({method: 'POST', url: '/v1/discord-activity/call', headers});
    assert.equal(none.statusCode, 409);
    assert.equal(none.json().error, 'no_call');
    voice = true;
    const res = await app.inject({method: 'POST', url: '/v1/discord-activity/call', headers});
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().url, 'https://solar.test/vocal/chan42?t=x');
    assert.equal((await app.inject({method: 'POST', url: '/v1/discord-activity/call'})).statusCode, 401);
});
