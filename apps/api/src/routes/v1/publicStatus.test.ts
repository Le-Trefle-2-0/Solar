import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {registerPublicStatusRoutes, type PublicStatusDeps} from './publicStatus.js';

const NOW = 1_800_000_000_000;

async function status(deps: Partial<PublicStatusDeps>) {
    const app = Fastify();
    await registerPublicStatusRoutes(app, {
        pingDatabase: async () => undefined,
        botHealth: async () => null,
        now: () => NOW,
        ...deps,
    });
    const res = await app.inject('/v1/status');
    assert.equal(res.statusCode, 200);
    return res.json();
}

test('status: the database and the bot, nothing else (#346)', async () => {
    assert.deepEqual(await status({}), {database: 'ok', bot: 'unknown'});
    assert.deepEqual(await status({botHealth: async () => ({discord: 'ready', since: NOW - 3600_000, lastSeen: NOW - 30_000, ping: 40} as any)}),
        {database: 'ok', bot: 'ok'});
    // Silent for more than 3 minutes, or away from Discord as long
    assert.deepEqual(await status({botHealth: async () => ({discord: 'ready', since: NOW - 3600_000, lastSeen: NOW - 600_000, ping: 40} as any)}),
        {database: 'ok', bot: 'down'});
    assert.deepEqual(await status({botHealth: async () => ({discord: 'reconnecting', since: NOW - 600_000, lastSeen: NOW - 10_000, ping: null} as any)}),
        {database: 'ok', bot: 'down'});
});

test('status: a database that fails says so; the bot is then unknown', async () => {
    assert.deepEqual(await status({pingDatabase: async () => { throw new Error('ECONNREFUSED 10.0.0.3:3306'); }}), {database: 'down', bot: 'unknown'});
});
