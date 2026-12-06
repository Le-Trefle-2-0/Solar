import {test} from 'node:test';
import assert from 'node:assert/strict';
import {teamLoad, topFifthShare, type Shift} from './teamLoad.js';

const NOW = new Date('2026-12-16T12:00:00Z');
// One shift per evening for `days` days from `first`, each a distinct permanence
const evenings = (userId: string, first: string, days: number): Shift[] =>
    Array.from({length: days}, (_, i) => {
        const start = new Date(new Date(first).getTime() + i * 24 * 3600_000);
        return {userId, eventId: `e${start.toISOString().slice(0, 10)}`, start};
    });

test('the month: how many volunteers, by bucket, how many beyond 6, never who', () => {
    const shifts = [
        ...evenings('a', '2026-12-01T19:00:00Z', 8),
        ...evenings('b', '2026-12-02T19:00:00Z', 3),
        ...evenings('c', '2026-12-03T19:00:00Z', 1),
        // November and January do not count in December
        ...evenings('d', '2026-11-20T19:00:00Z', 2),
        ...evenings('d', '2027-01-05T19:00:00Z', 2),
        // Two slots of one permanence: one permanence
        {userId: 'c', eventId: 'e2026-12-03', start: new Date('2026-12-03T21:00:00Z')},
    ];
    const load = teamLoad(shifts, NOW, 0);
    assert.equal(load.month.volunteers, 3);
    assert.equal(load.month.permanences, 12);
    assert.deepEqual(load.month.buckets.map(b => b.volunteers), [1, 1, 0, 1]);
    assert.equal(load.month.overloaded, 1);
    assert.equal(JSON.stringify(load).includes('"a"'), false);
    assert.equal(load.trend.length, 6);
    assert.equal(load.trend[4].volunteers, 1);
});

test('weeks: heavy ones (3 or more) and, with a cap, those beyond it', () => {
    // Week of Monday 14 December: a has 4, b has 2
    const shifts = [...evenings('a', '2026-12-14T19:00:00Z', 4), ...evenings('b', '2026-12-14T19:00:00Z', 2)];
    const load = teamLoad(shifts, NOW, 3);
    const current = load.weeks[3];
    assert.equal(current.from, '2026-12-13T23:00:00.000Z');
    assert.deepEqual({volunteers: current.volunteers, heavy: current.heavy, overCap: current.overCap}, {volunteers: 2, heavy: 1, overCap: 1});
    assert.equal(teamLoad(shifts, NOW, 0).weeks[3].overCap, null);
});

test('the busiest fifth\'s share', () => {
    assert.equal(topFifthShare([]), null);
    assert.equal(topFifthShare([10, 1, 1, 1, 1, 1, 1, 1, 1, 2]), 12 / 20);
    assert.equal(topFifthShare([4]), 1);
});
