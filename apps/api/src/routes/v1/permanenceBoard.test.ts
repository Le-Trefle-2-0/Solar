import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {registerPermanenceBoardRoutes, type BoardMessage, type PermanenceBoardDeps} from './permanenceBoard.js';

const MANAGER = ['tickets.attribute', 'tickets.read_all', 'tickets.send_message_all'];
const at = (min: number) => new Date(Date.UTC(2026, 11, 3, 20, min));

function build(as: string | null, perms: string[], managers: string[]) {
    const asked: string[][] = [];
    const deps: PermanenceBoardDeps = {
        authenticate: async () => as,
        getPermissions: async () => perms,
        managerIds: async () => managers,
        openTickets: async () => [
            {id: 7, channelId: 'c7', statusName: 'waiting', source: 'web', createdAt: at(0), voice: false, voiceStartedAt: null, assignedUserId: null, volunteerName: null},
            {id: 8, channelId: 'c8', statusName: 'started', source: 'discord', createdAt: at(5), voice: true, voiceStartedAt: at(10), assignedUserId: 'vol', volunteerName: 'Camille'},
        ],
        lastMessages: async (channelIds) => {
            asked.push(channelIds);
            const m = (id: number, channelId: string, min: number, userId: string | null, content: string, internal = false): BoardMessage =>
                ({id, channelId, createdAt: at(min), userId, authorName: userId ? 'Camille' : null, content, internal});
            return [m(3, 'c8', 12, 'vol', 'Je vous écoute.'), m(2, 'c8', 11, null, 'x'.repeat(400)), m(4, 'c8', 13, 'ref', 'Identité révélée', true)];
        },
    };
    const app = Fastify();
    registerPermanenceBoardRoutes(app, deps);
    return {app, asked};
}

test('#338: the board is for the active managers only (#334), not a manager listening today nor admin.sudo alone', async () => {
    assert.equal((await build(null, MANAGER, ['ref']).app.inject('/v1/permanence/board')).statusCode, 401);
    for (const [perms, managers] of [[MANAGER, ['other']], [['admin.sudo'], []], [['tickets.send_message'], ['ref']]] as const) {
        const {app, asked} = build('ref', [...perms], [...managers]);
        const res = await app.inject('/v1/permanence/board');
        assert.equal(res.statusCode, 403, perms.join());
        // Nothing read before the check
        assert.deepEqual(asked, []);
    }
});

test('#338: open écoutes with their durations, volunteer and last messages, oldest first', async () => {
    const {app} = build('ref', MANAGER, ['ref']);
    const res = await app.inject('/v1/permanence/board');
    assert.equal(res.statusCode, 200);
    const [waiting, call] = res.json().tickets;
    assert.deepEqual([waiting.reference, waiting.volunteer, waiting.callStartedAt, waiting.lastMessages], ['00007', null, null, []]);
    assert.equal(call.callStartedAt, at(10).toISOString());
    assert.deepEqual(call.volunteer, {id: 'vol', name: 'Camille'});
    assert.deepEqual(call.lastMessages.map((m: any) => [m.author, m.name]), [['person', null], ['team', 'Camille'], ['note', null]]);
    // A glance: long messages are cut
    assert.ok(call.lastMessages[0].content.length <= 280);
    // Never the person's identifier
    assert.ok(!JSON.stringify(res.json()).includes('discordUserID'));
});
