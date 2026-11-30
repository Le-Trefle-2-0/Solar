import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {activityProps, apnsPayload, figuresKey, planActivity, type ActivityState} from './liveActivity.js';
import {registerLiveActivityRoutes, type LiveActivityDeps} from '../routes/v1/liveActivity.js';

const now = new Date('2026-11-30T20:14:00Z');
const permanence = {title: 'Soir', end: new Date('2026-11-30T22:00:00Z')};
const props = activityProps(permanence, {waiting: 1, available: 2, inTicket: 1}, now);
const state = (s: Partial<ActivityState> = {}): ActivityState => ({
    token: 't', userId: 'u1', stillOnDuty: true, permanenceEnded: false, lastSent: null, lastSentAt: null, ...s,
});

test('figures in Paris time, the time of reading apart from the figures', () => {
    assert.equal(props.endsAt, '23:00');
    assert.equal(props.updatedAt, '21:14');
    const later = activityProps(permanence, {waiting: 1, available: 2, inTicket: 1}, new Date(now.getTime() + 60_000));
    assert.equal(figuresKey(later), figuresKey(props));
});

test('the activity ends when the permanence ended or its manager left', () => {
    assert.deepEqual(planActivity(state({permanenceEnded: true}), props, now), {token: 't', kind: 'end'});
    assert.deepEqual(planActivity(state({stillOnDuty: false}), props, now), {token: 't', kind: 'end'});
});

test('figures are pushed when they change, urgently when more écoutes wait', () => {
    assert.deepEqual(planActivity(state(), props, now), {token: 't', kind: 'update', urgent: true});
    const sent = state({lastSent: figuresKey(props), lastSentAt: now});
    assert.equal(planActivity(sent, props, now), null);
    const fewer = activityProps(permanence, {waiting: 0, available: 1, inTicket: 2}, now);
    assert.deepEqual(planActivity(sent, fewer, now), {token: 't', kind: 'update', urgent: false});
    const more = activityProps(permanence, {waiting: 3, available: 2, inTicket: 1}, now);
    assert.deepEqual(planActivity(sent, more, now), {token: 't', kind: 'update', urgent: true});
});

test('unchanged figures are pushed again after twenty minutes', () => {
    const sent = state({lastSent: figuresKey(props), lastSentAt: new Date(now.getTime() - 20 * 60_000)});
    assert.deepEqual(planActivity(sent, props, now), {token: 't', kind: 'update', urgent: false});
});

test('APNs payload: content-state as the app reads it; an end dismisses at once', () => {
    const update = apnsPayload('update', props, now);
    assert.equal(update.aps.event, 'update');
    assert.deepEqual(update.aps['content-state'], {name: 'PermanenceActivity', props: JSON.stringify(props)});
    assert.equal(update.aps['stale-date'], Math.floor(now.getTime() / 1000) + 30 * 60);
    const end = apnsPayload('end', props, now);
    assert.equal(end.aps['dismissal-date'], Math.floor(now.getTime() / 1000));
});

function build(perms: string[], presentIn: string | null = 'ev1') {
    const saved: string[][] = [];
    const removed: string[][] = [];
    let nudged = 0;
    const deps: LiveActivityDeps = {
        authenticate: async (req: any) => (req.headers['x-user'] === 'none' ? null : 'u1'),
        getPermissions: async () => perms,
        presentIn: async () => presentIn,
        save: async (...a) => void saved.push(a),
        remove: async (...a) => void removed.push(a),
        nudge: () => void nudged++,
    };
    const app = Fastify();
    registerLiveActivityRoutes(app, deps);
    return {app, saved, removed, nudged: () => nudged};
}

const token = 'AB'.repeat(32);

test('a present manager registers the token of their activity', async () => {
    const {app, saved, nudged} = build(['tickets.attribute']);
    const res = await app.inject({method: 'POST', url: '/v1/permanence/live-activity', payload: {token}});
    assert.equal(res.statusCode, 200);
    assert.deepEqual(saved, [[token.toLowerCase(), 'u1', 'ev1']]);
    assert.equal(nudged(), 1);
});

test('refused: not signed in, not a manager, not present, not a token', async () => {
    assert.equal((await build(['tickets.attribute']).app.inject({method: 'POST', url: '/v1/permanence/live-activity', headers: {'x-user': 'none'}, payload: {token}})).statusCode, 401);
    assert.equal((await build([]).app.inject({method: 'POST', url: '/v1/permanence/live-activity', payload: {token}})).statusCode, 403);
    assert.equal((await build(['tickets.attribute'], null).app.inject({method: 'POST', url: '/v1/permanence/live-activity', payload: {token}})).statusCode, 409);
    assert.equal((await build(['tickets.attribute']).app.inject({method: 'POST', url: '/v1/permanence/live-activity', payload: {token: 'not/a token'}})).statusCode, 400);
});

test('a volunteer removes only their own token', async () => {
    const {app, removed} = build([]);
    assert.equal((await app.inject({method: 'DELETE', url: '/v1/permanence/live-activity', payload: {token}})).statusCode, 200);
    assert.deepEqual(removed, [[token.toLowerCase(), 'u1']]);
});
