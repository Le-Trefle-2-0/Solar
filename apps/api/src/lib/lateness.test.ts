import {test} from 'node:test';
import assert from 'node:assert/strict';
import {latecomers} from './lateness.js';

const start = new Date('2026-12-18T19:00:00Z');
const at = (minutes: number) => new Date(start.getTime() + minutes * 60_000);
const reg = (userId: string, minutes = -60 * 24) => ({userId, registeredAt: at(minutes)});

test('joined in the first 10 minutes (or before the start): not late', () => {
    assert.deepEqual(latecomers({start, registrations: [reg('a'), reg('b')], presences: [
        {userId: 'a', joinedAt: at(-5)}, {userId: 'b', joinedAt: at(10)},
    ]}), []);
});

test('not joined yet, or joined after 10 minutes: late, with the arrival', () => {
    assert.deepEqual(latecomers({start, registrations: [reg('a'), reg('b')], presences: [{userId: 'b', joinedAt: at(25)}]}), [
        {userId: 'a', arrivedAt: null},
        {userId: 'b', arrivedAt: at(25)},
    ]);
});

test('the first arrival counts, whatever came after', () => {
    assert.deepEqual(latecomers({start, registrations: [reg('a')], presences: [
        {userId: 'a', joinedAt: at(40)}, {userId: 'a', joinedAt: at(3)},
    ]}), []);
});

test('registered once the 10 minutes were over (a reinforcement): not late', () => {
    assert.deepEqual(latecomers({start, registrations: [reg('a', 30)], presences: []}), []);
    assert.deepEqual(latecomers({start, registrations: [reg('a', 9)], presences: []}), [{userId: 'a', arrivedAt: null}]);
});

test('registered on two slots of the same permanence: late once', () => {
    assert.deepEqual(latecomers({start, registrations: [reg('a'), reg('a')], presences: []}), [{userId: 'a', arrivedAt: null}]);
});
