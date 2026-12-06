import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as api from './quietTime.js';
import {DEFAULT_QUIET, inRange, onDutyAt, parisClock, parseDaysOff, quietReason, scheduledQuiet, scheduledQuietUntil, silences} from './quietTime.js';

// Paris is UTC+1 in December: 21:00Z is 22:00 in Paris
const at = (iso: string) => new Date(iso).getTime();
const WEDNESDAY_2230 = at('2026-12-09T21:30:00Z');
const WEDNESDAY_1500 = at('2026-12-09T14:00:00Z');
const THURSDAY_0745 = at('2026-12-10T06:45:00Z');

test('the Paris clock gives the weekday and the minutes after midnight', () => {
    assert.deepEqual(parisClock(WEDNESDAY_2230), {weekday: 3, minutes: 22 * 60 + 30});
    assert.deepEqual(parisClock(at('2026-12-13T23:30:00Z')), {weekday: 1, minutes: 30});
    // Summer time: UTC+2
    assert.deepEqual(parisClock(at('2026-07-01T20:00:00Z')), {weekday: 3, minutes: 22 * 60});
});

test('a range may go past midnight; an empty one never holds', () => {
    assert.equal(inRange(1320, 480, 23 * 60), true);
    assert.equal(inRange(1320, 480, 7 * 60), true);
    assert.equal(inRange(1320, 480, 8 * 60), false);
    assert.equal(inRange(1320, 480, 12 * 60), false);
    assert.equal(inRange(600, 720, 650), true);
    assert.equal(inRange(600, 600, 600), false);
});

test('days off are read leniently and kept in order', () => {
    assert.deepEqual(parseDaysOff('7, 3,3,x,9,1'), [1, 3, 7]);
    assert.deepEqual(parseDaysOff(''), []);
    assert.deepEqual(parseDaysOff(null), []);
});

test('the schedule: quiet hours by default, days off all day', () => {
    assert.equal(scheduledQuiet(DEFAULT_QUIET, WEDNESDAY_2230), 'quietHours');
    assert.equal(scheduledQuiet(DEFAULT_QUIET, THURSDAY_0745), 'quietHours');
    assert.equal(scheduledQuiet(DEFAULT_QUIET, WEDNESDAY_1500), null);
    assert.equal(scheduledQuiet({...DEFAULT_QUIET, daysOff: [3]}, WEDNESDAY_1500), 'dayOff');
    assert.equal(scheduledQuiet({...DEFAULT_QUIET, quietHours: false}, WEDNESDAY_2230), null);
});

test('why a member is left alone: by hand first, then a permanence of theirs wins over the schedule', () => {
    const base = {prefs: DEFAULT_QUIET, manualDnd: false, onDuty: false};
    assert.equal(quietReason({...base, manualDnd: true, onDuty: true, now: WEDNESDAY_1500}), 'dnd');
    assert.equal(quietReason({...base, onDuty: true, now: WEDNESDAY_2230}), null);
    assert.equal(quietReason({...base, now: WEDNESDAY_2230}), 'quietHours');
    assert.equal(quietReason({...base, now: WEDNESDAY_1500}), 'offDuty');
    assert.equal(quietReason({...base, prefs: {...DEFAULT_QUIET, onDutyOnly: false}, now: WEDNESDAY_1500}), null);
});

test('what each reason silences', () => {
    assert.equal(silences(null, 'addressed'), false);
    assert.equal(silences('offDuty', 'addressed'), true);
    assert.equal(silences('offDuty', 'planning'), false);
    assert.equal(silences('quietHours', 'planning'), true);
    assert.equal(silences('dayOff', 'reminder'), false);
    assert.equal(silences('dnd', 'reminder'), true);
});

test('the schedule ends at the next quarter of an hour out of it', () => {
    assert.equal(scheduledQuietUntil(DEFAULT_QUIET, WEDNESDAY_2230), at('2026-12-10T07:00:00Z'));
    assert.equal(scheduledQuietUntil(DEFAULT_QUIET, WEDNESDAY_1500), null);
    // A day off then the night: until 8 h the next morning
    assert.equal(scheduledQuietUntil({...DEFAULT_QUIET, daysOff: [3]}, WEDNESDAY_1500), at('2026-12-10T07:00:00Z'));
});

test('on duty from half an hour before a permanence to its end', () => {
    const permanence = [{start: '2026-12-09T19:00:00Z', end: '2026-12-09T22:00:00Z'}];
    assert.equal(onDutyAt(permanence, at('2026-12-09T18:29:00Z')), false);
    assert.equal(onDutyAt(permanence, at('2026-12-09T18:31:00Z')), true);
    assert.equal(onDutyAt(permanence, at('2026-12-09T21:59:00Z')), true);
    assert.equal(onDutyAt(permanence, at('2026-12-09T22:00:00Z')), false);
});

test('the web copy answers the same', async () => {
    // Test-only import across workspaces; the web package is CommonJS, hence the default fallback.
    const imported: any = await import('../../../web/lib/quiet-time.ts' as string);
    const web: typeof api = imported.quietReason ? imported : imported.default;
    const prefsList = [DEFAULT_QUIET, {...DEFAULT_QUIET, daysOff: [3, 6]}, {...DEFAULT_QUIET, quietHours: false, onDutyOnly: false}, {...DEFAULT_QUIET, quietStart: 600, quietEnd: 720}];
    for (let t = at('2026-12-07T00:00:00Z'); t < at('2026-12-14T00:00:00Z'); t += 37 * 60_000) {
        for (const prefs of prefsList) {
            for (const manualDnd of [false, true]) {
                for (const onDuty of [false, true]) {
                    const input = {prefs, manualDnd, onDuty, now: t};
                    assert.equal(web.quietReason(input), api.quietReason(input));
                }
            }
            assert.equal(web.scheduledQuietUntil(prefs, t), api.scheduledQuietUntil(prefs, t));
        }
    }
    for (const reason of [null, 'dnd', 'quietHours', 'dayOff', 'offDuty'] as const) {
        for (const kind of ['addressed', 'planning', 'reminder'] as const) assert.equal(web.silences(reason, kind), api.silences(reason, kind));
    }
});
