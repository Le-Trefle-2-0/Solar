import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {registerTeamLoadRoutes} from './teamLoad.js';

async function get(authedAs: string | null, permissions: string[]) {
    const app = Fastify();
    let read = false;
    await registerTeamLoadRoutes(app, {
        authenticate: async () => authedAs,
        permissionsOf: async () => permissions,
        shifts: async () => {
            read = true;
            return [{userId: 'secret-user', eventId: 'e1', start: new Date()}];
        },
        weeklyCap: async () => 2,
    });
    const res = await app.inject('/v1/admin/team-load');
    return {status: res.statusCode, body: res.body, read};
}

test('the team load needs management.view_team_load, and reads nothing otherwise', async () => {
    assert.equal((await get(null, [])).status, 401);
    for (const permissions of [[], ['management.view_stats'], ['management.manage_accounts']]) {
        const res = await get('u1', permissions);
        assert.deepEqual({status: res.status, read: res.read}, {status: 403, read: false});
    }
    assert.equal((await get('u1', ['admin.sudo'])).status, 200);
});

test('figures only: no member id in the answer', async () => {
    const res = await get('u1', ['management.view_team_load']);
    assert.equal(res.status, 200);
    assert.equal(res.body.includes('secret-user'), false);
    assert.equal(JSON.parse(res.body).load.month.volunteers, 1);
    assert.equal(JSON.parse(res.body).load.cap, 2);
});
