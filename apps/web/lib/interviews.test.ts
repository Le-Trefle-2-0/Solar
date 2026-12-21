import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canChange, freeStarts, interviewIcs, isCallOpen, mergeAvailability, overlaps, parisTime, pickParticipants, repeatDays, satisfies, slotDay, slotLabel} from './interviews';

const anyOf = (...ids: string[]) => ({people: ids.map(userId => ({userId, required: false})), min: 1});

const H = 3600_000;
const now = Date.UTC(2026, 11, 10, 9, 0);
const at = (hours: number) => new Date(now + hours * H);

test('slots overlap when one starts before the other ends', () => {
    assert.ok(overlaps({startsAt: at(0), durationMin: 60}, {startsAt: at(0.5), durationMin: 30}));
    assert.ok(!overlaps({startsAt: at(0), durationMin: 60}, {startsAt: at(1), durationMin: 30}), 'back to back');
});

test('free times: one interview after the other in each availability, around those booked, 12 hours ahead', () => {
    const availability = [
        {userId: 'a', startsAt: at(24), endsAt: at(26)},        // 4 × 30 min
        {userId: 'b', startsAt: at(25), endsAt: at(26.25)},     // 2 (the last 15 min are too short)
        {userId: 'a', startsAt: at(6), endsAt: at(8)},          // too soon
    ];
    const booked = [{userIds: ['a'], startsAt: at(24.5), durationMin: 30}];
    const starts = freeStarts(availability, booked, anyOf('a', 'b'), 30, now);
    assert.deepEqual(starts.map(s => [(s.startsAt.getTime() - now) / H, s.free]), [
        [24, ['a']], [25, ['a', 'b']], [25.5, ['a', 'b']],
    ]);
    // 45-minute interviews: 24:00 overlaps the booked one, the next starts when it ends
    assert.deepEqual(freeStarts([availability[0]], booked, anyOf('a'), 45, now).map(s => (s.startsAt.getTime() - now) / H), [25]);
    // Someone who is not an interviewer of this recruitment offers nothing
    assert.deepEqual(freeStarts(availability, booked, anyOf('c'), 30, now), []);
});

test('free times with a rule: everyone required, or a minimum of people together', () => {
    const availability = [
        {userId: 'a', startsAt: at(24), endsAt: at(27)},
        {userId: 'b', startsAt: at(25), endsAt: at(26)},
        {userId: 'c', startsAt: at(25.5), endsAt: at(27)},
    ];
    const hours = (rule: Parameters<typeof freeStarts>[2]) => freeStarts(availability, [], rule, 30, now).map(s => (s.startsAt.getTime() - now) / H);
    // a and b required: only when both are free
    assert.deepEqual(hours({people: [{userId: 'a', required: true}, {userId: 'b', required: true}, {userId: 'c', required: false}], min: 1}), [25, 25.5]);
    // Two people at least, any of them: 25 (a, b), 25.5 (a, b, c), then 26 and 26.5 (a, c)
    assert.deepEqual(hours({...anyOf('a', 'b', 'c'), min: 2}), [25, 25.5, 26, 26.5]);
    // c required and two people: from 25.5
    assert.deepEqual(hours({people: [{userId: 'a', required: false}, {userId: 'b', required: false}, {userId: 'c', required: true}], min: 2}), [25.5, 26, 26.5]);
    assert.ok(!satisfies({...anyOf('a', 'b'), min: 3}, ['a', 'b']), 'more people asked than there are');
});

test('availabilities touching or overlapping merge into one', () => {
    const existing = [
        {id: 'x', startsAt: at(9), endsAt: at(12)},
        {id: 'y', startsAt: at(14), endsAt: at(16)},
        {id: 'z', startsAt: at(20), endsAt: at(21)},
    ];
    const merged = mergeAvailability(existing, {startsAt: at(11), endsAt: at(14)});
    assert.deepEqual([(merged.startsAt.getTime() - now) / H, (merged.endsAt.getTime() - now) / H, merged.replaces.sort()], [9, 16, ['x', 'y']]);
    assert.deepEqual(mergeAvailability(existing, {startsAt: at(17), endsAt: at(18)}).replaces, []);
});

test('the participants: the required ones, then the least busy that day (then overall) up to the minimum', () => {
    const booked = [
        {userIds: ['a'], startsAt: at(24)},
        {userIds: ['b'], startsAt: at(48)}, {userIds: ['b'], startsAt: at(49)},
    ];
    const day = slotDay({startsAt: at(25), durationMin: 30});
    assert.deepEqual(pickParticipants(anyOf('a', 'b'), ['a', 'b'], booked, day), ['b']);
    assert.deepEqual(pickParticipants(anyOf('a', 'b', 'c'), ['a', 'b', 'c'], booked, day), ['c']);
    assert.deepEqual(pickParticipants({...anyOf('a', 'b', 'c'), min: 2}, ['a', 'b', 'c'], booked, day), ['c', 'b']);
    assert.deepEqual(pickParticipants({people: [{userId: 'a', required: true}, {userId: 'b', required: false}], min: 1}, ['a', 'b'], booked, day), ['a']);
    assert.equal(pickParticipants(anyOf('a'), [], booked, day), null);
});

test('a repeated availability falls on the chosen weekdays until the last day', () => {
    // Thursday 10 December 2026 to Thursday 24: Mondays and Thursdays
    assert.deepEqual(repeatDays('2026-12-10', [1, 4], '2026-12-24'), ['2026-12-10', '2026-12-14', '2026-12-17', '2026-12-21', '2026-12-24']);
    assert.deepEqual(repeatDays('2026-12-10', [1], '2026-12-09'), []);
    assert.equal(repeatDays('2026-01-01', [0, 1, 2, 3, 4, 5, 6], '2027-12-31').length, 120);
});

test('an interview can be moved until 2 hours before; its call opens 15 minutes before', () => {
    assert.ok(canChange({startsAt: at(3), durationMin: 30}, now));
    assert.ok(!canChange({startsAt: at(1), durationMin: 30}, now));
    const slot = {startsAt: at(0.2), durationMin: 30};
    assert.ok(isCallOpen(slot, now), '12 minutes before');
    assert.ok(!isCallOpen({startsAt: at(1), durationMin: 30}, now));
    assert.ok(!isCallOpen({startsAt: at(-2), durationMin: 30}, now), 'long over');
});

test('labels in Paris time', () => {
    assert.equal(slotLabel({startsAt: at(0), durationMin: 45}), 'jeudi 10 décembre, 10:00 – 10:45');
    assert.equal(slotDay({startsAt: new Date(Date.UTC(2026, 11, 10, 23, 30)), durationMin: 30}), '2026-12-11');
});

test('calendar invitation: dates in UTC, text escaped, cancellation with the same UID', () => {
    const ics = interviewIcs({id: 's1', startsAt: at(0), durationMin: 30}, 'Entretien, Le Trèfle', 'Ligne 1\nLigne 2', 'https://x.org/c', false, new Date(now));
    assert.match(ics, /DTSTART:20261210T090000Z\r\nDTEND:20261210T093000Z/);
    assert.ok(ics.includes(String.raw`SUMMARY:Entretien\, Le Trèfle`));
    assert.ok(ics.includes(String.raw`DESCRIPTION:Ligne 1\nLigne 2\nhttps://x.org/c`));
    const cancel = interviewIcs({id: 's1', startsAt: at(0), durationMin: 30}, 't', 'd', 'u', true);
    assert.match(cancel, /METHOD:CANCEL[\s\S]*UID:interview-s1@solar.letrefle.org[\s\S]*STATUS:CANCELLED/);
});

test('a Paris day and time, as an instant (winter and summer time)', () => {
    assert.equal(parisTime('2026-12-10', '18:30')?.toISOString(), '2026-12-10T17:30:00.000Z');
    assert.equal(parisTime('2026-07-01', '09:00')?.toISOString(), '2026-07-01T07:00:00.000Z');
    assert.equal(parisTime('2026-12-10', '25h'), null);
});
