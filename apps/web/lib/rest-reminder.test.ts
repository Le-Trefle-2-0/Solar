import {test} from 'node:test';
import assert from 'node:assert/strict';
import {daysUpTo, parisDay, restReminderDue} from './rest-reminder';

const NOW = Date.parse('2026-12-20T10:00:00Z');
const fortnight = daysUpTo('2026-12-20', 14);

test('days are Paris days', () => {
    assert.equal(parisDay(Date.parse('2026-12-20T23:30:00Z')), '2026-12-21');
    assert.equal(parisDay(Date.parse('2026-07-01T21:59:00Z')), '2026-07-01');
    assert.deepEqual(daysUpTo('2026-03-01', 3), ['2026-03-01', '2026-02-28', '2026-02-27']);
});

test('due after 14 days in a row, not with a day missing', () => {
    const base = {enabled: true, today: '2026-12-20', lastShownAt: null, now: NOW};
    assert.equal(restReminderDue({...base, activeDays: fortnight}), true);
    assert.equal(restReminderDue({...base, activeDays: fortnight.filter(d => d !== '2026-12-13')}), false);
    assert.equal(restReminderDue({...base, activeDays: fortnight.slice(0, 13)}), false);
});

test('once every 30 days at most, and never when turned off', () => {
    const base = {enabled: true, today: '2026-12-20', activeDays: fortnight, now: NOW};
    assert.equal(restReminderDue({...base, lastShownAt: NOW - 29 * 24 * 3600_000}), false);
    assert.equal(restReminderDue({...base, lastShownAt: NOW - 31 * 24 * 3600_000}), true);
    assert.equal(restReminderDue({...base, enabled: false, lastShownAt: null}), false);
});
