import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bridgeActive, bridgeSchema, parseBridge, toDiscordText} from './volunteersBridge.js';

const HOOK = 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz_0123-ABC';

test('mentions: the Discord mention of a linked member, the pseudo otherwise', () => {
    const text = toDiscordText('Salut <@u1> et <@u2> !', new Map([['u1', '111111111111111111']]), new Map([['u2', 'Marie']]));
    assert.equal(text, 'Salut <@111111111111111111> et @Marie !');
});

test('settings: only a Discord webhook address and channel id; active with both', () => {
    assert.equal(bridgeSchema.safeParse({enabled: true, channelId: '123456789012345678', webhookUrl: 'https://evil.example/api/webhooks/1/x'}).success, false);
    assert.equal(bridgeSchema.safeParse({enabled: true, channelId: '123456789012345678', webhookUrl: HOOK}).success, true);
    const stored = parseBridge(JSON.stringify({enabled: true, channelId: '123456789012345678', webhookUrl: HOOK}));
    assert.equal(bridgeActive(stored), true);
    assert.equal(bridgeActive({...stored, webhookUrl: null}), false);
    assert.equal(bridgeActive(parseBridge('not json')), false);
});
