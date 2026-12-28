import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bridgeActive, bridgeName, bridgeSchema, parseBridge, toDiscordText} from './volunteersBridge.js';

const HOOK = 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz_0123-ABC';

test('mentions: the Discord mention of a linked member, the pseudo otherwise', () => {
    const text = toDiscordText('Salut <@u1> et <@u2> !', new Map([['u1', '111111111111111111']]), new Map([['u2', 'Marie']]));
    assert.equal(text, 'Salut <@111111111111111111> et @Marie !');
});

test('name on Discord: the pseudo, else the first name, never the full name nor an e-mail address', () => {
    assert.equal(bridgeName({displayUsername: 'Rem', firstName: 'Rémy', name: 'Rémy Exemple'}), 'Rem');
    assert.equal(bridgeName({displayUsername: null, firstName: 'Jean Marie', name: 'Jean Marie Exemple'}), 'Jean Marie');
    assert.equal(bridgeName({displayUsername: '', firstName: null, name: 'Rémy Exemple'}), 'Rémy');
    assert.equal(bridgeName({displayUsername: null, firstName: null, name: 'remy@example.org'}), null);
    assert.equal(bridgeName({displayUsername: null, firstName: null, name: ''}), null);
});

test('channel mentions: the shared chats by name, any other unnamed (never an écoute on Discord)', () => {
    const text = toDiscordText('Voir <#1>, <#benevoles> et <#ticket-chan-42>', new Map(), new Map());
    assert.equal(text, 'Voir #Discussion BE libre, #Chat bénévoles et #salon Solar');
});

test('settings: a channel id from the page, a Discord webhook address only; active with both', () => {
    // The page picks a channel; the webhook is the bot's, never sent by the page
    assert.equal(bridgeSchema.safeParse({enabled: true, channelId: '123456789012345678'}).success, true);
    assert.equal(bridgeSchema.safeParse({enabled: true, channelId: '123456789012345678', webhookUrl: HOOK}).success, false);
    assert.equal(bridgeActive(parseBridge(JSON.stringify({enabled: true, channelId: '123456789012345678', webhookUrl: 'https://evil.example/api/webhooks/1/x'}))), false);
    const stored = parseBridge(JSON.stringify({enabled: true, channelId: '123456789012345678', webhookUrl: HOOK}));
    assert.equal(bridgeActive(stored), true);
    assert.equal(bridgeActive({...stored, webhookUrl: null}), false);
    assert.equal(bridgeActive(parseBridge('not json')), false);
});

test('webhook: the bot reuses its own, or creates one; a missing permission is explained', async () => {
    const {ensureWebhook} = await import('./discordSetup.js');
    const calls: string[] = [];
    const fake = (hooks: unknown[], status = 200) => (async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method} ${url}`);
        if (status !== 200) return new Response('', {status});
        return init?.method === 'POST' ? Response.json({id: '222222222222222222', token: 'newtoken', type: 1}) : Response.json(hooks);
    }) as typeof fetch;

    const mine = {id: '111111111111111111', token: 'mytoken', type: 1, application_id: 'app'};
    const theirs = {id: '333333333333333333', token: 'other', type: 1, application_id: 'someone-else'};
    assert.equal(await ensureWebhook('t', '444444444444444444', 'app', fake([theirs, mine])),
        'https://discord.com/api/webhooks/111111111111111111/mytoken');
    calls.length = 0;
    assert.equal(await ensureWebhook('t', '444444444444444444', 'app', fake([theirs])),
        'https://discord.com/api/webhooks/222222222222222222/newtoken');
    assert.deepEqual(calls.map(c => c.split(' ')[0]), ['GET', 'POST']);
    await assert.rejects(ensureWebhook('t', '444444444444444444', 'app', fake([], 403)), /Gérer les webhooks/);
});
