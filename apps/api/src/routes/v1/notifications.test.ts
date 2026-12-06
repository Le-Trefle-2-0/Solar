import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {DEFAULT_PREFERENCES, registerNotificationsRoutes, type NotificationPreferences} from './notifications.js';

async function setup(authedAs: string | null, stored: NotificationPreferences | null = null) {
    const app = Fastify();
    const saved: Array<{userId: string; changes: Partial<NotificationPreferences>}> = [];
    const asked: Array<{userId: string; from: Date; to: Date}> = [];
    await registerNotificationsRoutes(app, {
        authenticate: async () => authedAs,
        getPreferences: async () => stored,
        savePreferences: async (userId, changes) => {
            saved.push({userId, changes});
            return {...DEFAULT_PREFERENCES, ...stored, ...changes};
        },
        upcomingPermanences: async (userId, from, to) => {
            asked.push({userId, from, to});
            return [{id: 'e1', title: 'Permanence du soir', start: new Date('2026-11-29T20:00:00Z'), end: new Date('2026-11-29T23:00:00Z')}];
        },
    });
    return {app, saved, asked};
}

test('401 without authentication, on every route', async () => {
    const {app} = await setup(null);
    assert.equal((await app.inject('/v1/notifications/preferences')).statusCode, 401);
    assert.equal((await app.inject({method: 'PUT', url: '/v1/notifications/preferences', payload: {}})).statusCode, 401);
    assert.equal((await app.inject('/v1/notifications/permanences')).statusCode, 401);
});

test('a volunteer who never saved anything gets the defaults', async () => {
    const {app} = await setup('u1');
    const res = await app.inject('/v1/notifications/preferences');
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json().preferences, DEFAULT_PREFERENCES);
});

test('saved choices are returned', async () => {
    const stored = {...DEFAULT_PREFERENCES, ticketMessage: false, permanenceLead: 30};
    const {app} = await setup('u1', stored);
    assert.deepEqual((await app.inject('/v1/notifications/preferences')).json().preferences, stored);
});

test('a change is saved for the signed-in volunteer only', async () => {
    const {app, saved} = await setup('u1');
    const res = await app.inject({method: 'PUT', url: '/v1/notifications/preferences', payload: {permanenceStart: false}});
    assert.equal(res.statusCode, 200);
    assert.deepEqual(saved, [{userId: 'u1', changes: {permanenceStart: false}}]);
    assert.equal(res.json().preferences.permanenceStart, false);
});

test('unknown fields, wrong types and unsupported lead times are refused', async () => {
    const {app, saved} = await setup('u1');
    for (const payload of [{userId: 'u2'}, {ticketMessage: 'yes'}, {ticketOpened: 1}, {permanenceLead: 7}, {permanenceLead: -5}]) {
        const res = await app.inject({method: 'PUT', url: '/v1/notifications/preferences', payload});
        assert.equal(res.statusCode, 400, JSON.stringify(payload));
    }
    assert.equal(saved.length, 0);
});

test('permanences: the volunteer\'s own, not over yet and starting within the next day', async () => {
    const {app, asked} = await setup('u1');
    const before = Date.now();
    const res = await app.inject('/v1/notifications/permanences');
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().permanences[0].id, 'e1');
    assert.equal(asked[0].userId, 'u1');
    // Not over now: one in progress counts (who is on duty), one that has ended does not
    assert.ok(asked[0].from.getTime() >= before && asked[0].from.getTime() <= Date.now());
    const day = asked[0].to.getTime() - before;
    assert.ok(day > 23 * 3600 * 1000 && day <= 24 * 3600 * 1000 + 1000);
});

test('devices: the signed-in volunteer registers and removes their own phone', async () => {
    const saved: string[][] = [];
    const removed: string[][] = [];
    const build = async (as: string | null) => {
        const app = Fastify();
        await registerNotificationsRoutes(app, {
            authenticate: async () => as,
            getPreferences: async () => null,
            savePreferences: async () => DEFAULT_PREFERENCES,
            upcomingPermanences: async () => [],
            saveDevice: async (userId, token, platform) => void saved.push([userId, token, platform]),
            removeDevice: async (userId, token) => void removed.push([userId, token]),
        });
        return app;
    };
    const token = 'ExponentPushToken[abcdefghij0123]';
    const app = await build('u1');
    assert.equal((await app.inject({method: 'POST', url: '/v1/notifications/devices', payload: {token, platform: 'ios'}})).statusCode, 200);
    assert.deepEqual(saved, [['u1', token, 'ios']]);
    assert.equal((await app.inject({method: 'DELETE', url: '/v1/notifications/devices', payload: {token}})).statusCode, 200);
    assert.deepEqual(removed, [['u1', token]]);
    // Not a push token, or another field: refused
    assert.equal((await app.inject({method: 'POST', url: '/v1/notifications/devices', payload: {token: 'https://evil', platform: 'ios'}})).statusCode, 400);
    assert.equal((await app.inject({method: 'POST', url: '/v1/notifications/devices', payload: {token, platform: 'ios', userId: 'u2'}})).statusCode, 400);
    const anonymous = await build(null);
    assert.equal((await anonymous.inject({method: 'POST', url: '/v1/notifications/devices', payload: {token, platform: 'ios'}})).statusCode, 401);
});

test('well-being choices: quiet hours by quarter of an hour, days off as weekdays', async () => {
    const {app, saved} = await setup('u1');
    const ok = await app.inject({method: 'PUT', url: '/v1/notifications/preferences', payload: {onDutyOnly: false, quietStart: 1380, quietEnd: 420, daysOff: [3, 7], restReminder: false}});
    assert.equal(ok.statusCode, 200);
    assert.deepEqual(saved[0].changes, {onDutyOnly: false, quietStart: 1380, quietEnd: 420, daysOff: [3, 7], restReminder: false});
    for (const payload of [{quietStart: 1381}, {quietEnd: 1440}, {quietStart: -15}, {daysOff: [0]}, {daysOff: [8]}, {daysOff: 'mercredi'}, {restReminderAt: null}]) {
        const res = await app.inject({method: 'PUT', url: '/v1/notifications/preferences', payload});
        assert.equal(res.statusCode, 400, JSON.stringify(payload));
    }
    assert.equal(saved.length, 1);
});

test('whether I am left alone now, for myself only', async () => {
    const app = Fastify();
    const asked: string[] = [];
    await registerNotificationsRoutes(app, {
        authenticate: async () => 'u1',
        getPreferences: async () => null,
        savePreferences: async () => DEFAULT_PREFERENCES,
        upcomingPermanences: async () => [],
        quietNow: async (userId) => {
            asked.push(userId);
            return {reason: 'quietHours', until: 1_000};
        },
    });
    const res = await app.inject('/v1/notifications/quiet?userId=u2');
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json().quiet, {reason: 'quietHours', until: 1_000});
    assert.deepEqual(asked, ['u1']);
});
