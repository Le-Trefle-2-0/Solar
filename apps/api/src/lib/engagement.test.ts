import {test} from 'node:test';
import assert from 'node:assert/strict';
import {engagementSeries, engagementSnapshot, periodsOf, topFifthShare} from './engagement.js';

const d = (s: string) => new Date(`${s}T12:00:00`);

test('periods: months from the first, weeks from Monday', () => {
    const months = periodsOf(d('2026-01-15'), d('2026-03-02'), 'month');
    assert.deepEqual(months.map(p => p.key), ['2026-01-01', '2026-02-01', '2026-03-01']);
    const weeks = periodsOf(d('2026-12-02'), d('2026-12-09'), 'week');
    assert.deepEqual(weeks.map(p => p.key), ['2026-11-30', '2026-12-07']);
});

test('active, listeners, présence, retention, by month', () => {
    const periods = periodsOf(d('2026-01-01'), d('2026-02-28'), 'month');
    const {points, summary} = engagementSeries({
        tickets: [
            {createdAt: d('2026-01-05'), assignedUserId: 'a'},
            {createdAt: d('2026-01-06'), assignedUserId: 'a'},
            {createdAt: d('2026-01-07'), assignedUserId: 'b'},
            {createdAt: d('2026-01-08'), assignedUserId: null},
            {createdAt: d('2026-02-03'), assignedUserId: 'a'},
        ],
        presences: [
            {userId: 'c', eventId: 'e1', joinedAt: new Date('2026-01-10T19:00:00'), leftAt: new Date('2026-01-10T22:00:00')},
            {userId: 'c', eventId: 'e2', joinedAt: new Date('2026-02-10T19:00:00'), leftAt: new Date('2026-02-10T20:30:00')},
        ],
        slots: [{eventStart: d('2026-01-10'), goal: 4, filled: 3}, {eventStart: d('2026-02-10'), goal: 2, filled: 5}],
        withdrawals: [d('2026-01-09')],
        accountsCreated: [d('2026-01-02'), d('2026-02-02')],
        accountsClosed: [d('2026-02-20')],
        reinforcementCalls: [],
    }, periods, d('2026-03-01'));

    assert.deepEqual(points.map(p => [p.listeners, p.present, p.active, p.ecoutes]), [[2, 1, 3, 3], [1, 1, 2, 1]]);
    assert.equal(points[0].presenceHours, 3);
    assert.equal(points[0].ecoutesPerListener, 1.5);
    assert.equal(points[0].retention, null);
    // a and c came back, b did not: 2 of 3
    assert.equal(points[1].retention, 0.67);
    // Extra volunteers on a slot do not count
    assert.deepEqual(points.map(p => p.fillRate), [0.75, 1]);
    assert.equal(summary.fillRate, 0.83);
    assert.deepEqual([summary.active, summary.listeners, summary.ecoutes, summary.withdrawals, summary.newAccounts, summary.closedAccounts], [3, 2, 4, 1, 2, 1]);
});

test('reinforcement: arrivals within 30 minutes of a call for that permanence', () => {
    const periods = periodsOf(d('2026-01-01'), d('2026-01-31'), 'month');
    const call = new Date('2026-01-10T20:00:00');
    const {summary} = engagementSeries({
        tickets: [], slots: [], withdrawals: [], accountsCreated: [], accountsClosed: [],
        presences: [
            {userId: 'a', eventId: 'e1', joinedAt: new Date('2026-01-10T20:10:00'), leftAt: null},
            {userId: 'b', eventId: 'e1', joinedAt: new Date('2026-01-10T20:45:00'), leftAt: null},
            {userId: 'c', eventId: 'e2', joinedAt: new Date('2026-01-10T20:05:00'), leftAt: null},
            {userId: 'd', eventId: 'e1', joinedAt: new Date('2026-01-10T19:55:00'), leftAt: null},
        ],
        reinforcementCalls: [{eventId: 'e1', at: call}, {eventId: 'e1', at: new Date('2026-01-10T20:05:00')}],
    }, periods, d('2026-02-01'));
    assert.equal(summary.reinforcementCalls, 2);
    // a answered (counted once, not for both calls); b came too late, c to another permanence, d before
    assert.equal(summary.reinforcementAnswers, 1);
});

test('concentration: the share of the most active fifth', () => {
    assert.equal(topFifthShare([]), null);
    assert.equal(topFifthShare([10]), 1);
    assert.equal(topFifthShare([6, 1, 1, 1, 1]), 0.6);
    // Ten volunteers: the top two
    assert.equal(topFifthShare([5, 5, 1, 1, 1, 1, 1, 1, 1, 1]), 10 / 18);
});

test('snapshot: active, signed in, dormant and never active', () => {
    const now = d('2026-12-01');
    const day = (n: number) => new Date(now.getTime() - n * 86_400_000);
    const snap = engagementSnapshot({
        accounts: [
            {id: 'recent', createdAt: day(400), lastLoginAt: day(2)},
            {id: 'dormant', createdAt: day(400), lastLoginAt: day(200)},
            {id: 'never', createdAt: day(60), lastLoginAt: day(50)},
            {id: 'new', createdAt: day(5), lastLoginAt: null},
        ],
        lastEcoute: new Map([['recent', day(10)], ['dormant', day(150)]]),
        lastPresence: new Map(),
    }, now);
    assert.deepEqual(snap, {withAccess: 4, active30: 1, signedIn30: 1, dormant90: 1, neverActive: 1});
});
