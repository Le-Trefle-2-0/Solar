import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canActOnOthers, partHours} from './planning';

test('part hours: halves of the permanence, not fixed times', () => {
    const start = new Date(2026, 11, 3, 20, 0);
    assert.equal(partHours(start, new Date(2026, 11, 3, 23, 0), 'first'), '20h00-21h30');
    assert.equal(partHours(start, new Date(2026, 11, 3, 23, 0), 'second'), '21h30-23h00');
    assert.equal(partHours(new Date(2026, 11, 3, 18, 0), new Date(2026, 11, 3, 22, 0), 'second'), '20h00-22h00');
});

test('acting on others: _user only for slots of a role held, _all everywhere', () => {
    const can = (held: string[]) => (p: string) => held.includes(p);
    assert.equal(canActOnOthers(can(['permanence.register_other_user']), ['BE'], 'BE', 'register'), true);
    assert.equal(canActOnOthers(can(['permanence.register_other_user']), ['BE'], 'RBE', 'register'), false);
    assert.equal(canActOnOthers(can(['permanence.unregister_other_all']), [], 'RBE', 'unregister'), true);
    assert.equal(canActOnOthers(can(['permanence.unregister_other_all']), [], 'RBE', 'register'), false);
});

test('week range and deadline: Monday to Monday, registrations free until Monday 12:00', async () => {
    const {weekRange, weekDeadline, weekLabel} = await import('./planning');
    const {start, end} = weekRange(new Date(2026, 11, 10, 21, 0)); // Thursday 10 December
    assert.equal(start.getTime(), new Date(2026, 11, 7).getTime());
    assert.equal(end.getTime(), new Date(2026, 11, 14).getTime());
    assert.equal(weekDeadline(start).getTime(), new Date(2026, 11, 7, 12, 0).getTime());
    assert.equal(weekLabel(start), 'Semaine du 7 au 13 décembre');
    assert.equal(weekLabel(new Date(2026, 10, 30)), 'Semaine du 30 novembre au 6 décembre');
});

test('staffing: full, some places left, or a slot with nobody', async () => {
    const {staffing} = await import('./planning');
    const slot = (goalCount: number, registrationsCount: number) =>
        ({id: 's', role: 'BE', goalCount, registrationsCount, registrations: []});
    const event = (...roleSlots: ReturnType<typeof slot>[]) => ({id: 'e', title: 'P', start: '', end: '', roleSlots});
    assert.equal(staffing(event(slot(1, 1), slot(3, 3))).tone, 'full');
    assert.equal(staffing(event(slot(1, 1), slot(3, 2))).tone, 'partial');
    assert.equal(staffing(event(slot(1, 0), slot(3, 3))).tone, 'empty');
    assert.equal(staffing(event(slot(1, 1), slot(3, 2))).label, 'il manque 1 personne');
    // A target, not a limit: more than the target is still reached
    assert.equal(staffing(event(slot(1, 2), slot(3, 5))).tone, 'full');
});

test('slot hours: inside the permanence, across midnight, nothing sent for the whole of it', async () => {
    const {slotsPayload} = await import('./planning');
    const draft = (from: string, to: string) => ({role: 'BE', goalCount: 2, from, to, taken: 0});
    const ok = slotsPayload([draft('20:00', '23:00'), draft('21:30', '23:00')], '2026-12-03', '20:00', '23:00');
    assert.ok('slots' in ok);
    assert.equal(ok.slots[0].startsAt, null);
    assert.equal(ok.slots[1].startsAt, new Date(2026, 11, 3, 21, 30).toISOString());
    // 22:00-01:00: a slot from midnight to the end is the next day
    const night = slotsPayload([draft('00:00', '01:00')], '2026-12-03', '22:00', '01:00');
    assert.ok('slots' in night);
    assert.equal(night.slots[0].endsAt, new Date(2026, 11, 4, 1, 0).toISOString());
    assert.ok('error' in slotsPayload([draft('19:30', '22:00')], '2026-12-03', '20:00', '23:00'));
    assert.ok('error' in slotsPayload([draft('22:00', '21:00')], '2026-12-03', '20:00', '23:00'));
    assert.ok('error' in slotsPayload([draft('22:00', '23:30')], '2026-12-03', '20:00', '23:00'));
});

test('Paris deadline: Monday 12:00 Paris of the permanence week, winter and summer', async () => {
    const {parisRegistrationDeadline} = await import('./planning');
    // Thursday 3 December 2026, 20:00 Paris (UTC+1): Monday 30 November, 11:00 UTC
    assert.equal(parisRegistrationDeadline(new Date('2026-12-03T19:00:00Z')).toISOString(), '2026-11-30T11:00:00.000Z');
    // Sunday 23:30 Paris is still the same week (Sunday 6 December 2026 → Monday 30 November)
    assert.equal(parisRegistrationDeadline(new Date('2026-12-06T22:30:00Z')).toISOString(), '2026-11-30T11:00:00.000Z');
    // Monday itself, in summer (UTC+2): Monday 6 July 2026, 10:00 UTC
    assert.equal(parisRegistrationDeadline(new Date('2026-07-06T18:00:00Z')).toISOString(), '2026-07-06T10:00:00.000Z');
});
