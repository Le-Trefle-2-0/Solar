import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canActOnOthers, capOutcome, parseWeeklyCap, planningWeek, planSlotChanges, registrationDeadline} from './planningRules.js';

test('deadline: Monday 12:00 Paris time of the event week, in winter and summer', () => {
    // Thursday 26 November 2026, 20:00 Paris (UTC+1)
    assert.equal(registrationDeadline(new Date('2026-11-26T19:00:00Z')).toISOString(), '2026-11-23T11:00:00.000Z');
    // Sunday 5 July 2026, 22:00 Paris (UTC+2): same week, Monday 29 June
    assert.equal(registrationDeadline(new Date('2026-07-05T20:00:00Z')).toISOString(), '2026-06-29T10:00:00.000Z');
    // Monday 30 March 2026 just after midnight Paris, which is still Sunday in UTC
    assert.equal(registrationDeadline(new Date('2026-03-29T22:30:00Z')).toISOString(), '2026-03-30T10:00:00.000Z');
    // A Sunday event the day of the switch to summer time: Monday was still winter time
    assert.equal(registrationDeadline(new Date('2026-03-29T18:00:00Z')).toISOString(), '2026-03-23T11:00:00.000Z');
});

test('acting on others: _all on any slot, _user only on slots of a role the person holds', () => {
    const peer = {id: 'a', roles: ['Bénévole Écoutant'], permissions: ['permanence.register_other_user']};
    assert.equal(canActOnOthers(peer, 'Bénévole Écoutant', 'register'), true);
    assert.equal(canActOnOthers(peer, 'Référent', 'register'), false);
    assert.equal(canActOnOthers(peer, 'Bénévole Écoutant', 'unregister'), false);
    const all = {id: 'b', roles: [], permissions: ['permanence.unregister_other_all']};
    assert.equal(canActOnOthers(all, 'Référent', 'unregister'), true);
    assert.equal(canActOnOthers(all, 'Référent', 'register'), false);
    assert.equal(canActOnOthers({id: 'c', roles: [], permissions: ['admin.sudo']}, 'x', 'register'), true);
    assert.equal(canActOnOthers({id: 'd', roles: ['x'], permissions: []}, 'x', 'register'), false);
});

test('slot edits: create, update and delete, but never move a slot that has registrations', () => {
    const existing = [
        {id: 's1', role: 'BE', part: 'first', registrations: 2},
        {id: 's2', role: 'BE', part: 'second', registrations: 0},
        {id: 's3', role: 'RBE', part: null, registrations: 0},
    ];
    assert.deepEqual(planSlotChanges(existing, [
        {id: 's1', role: 'BE', goalCount: 4, part: 'first'},
        {id: 's2', role: 'RBE', goalCount: 1, part: null},
        {role: 'BE', goalCount: 2, part: 'second'},
    ]), {
        create: [{role: 'BE', goalCount: 2, part: 'second'}],
        update: [{id: 's1', role: 'BE', goalCount: 4, part: 'first'}, {id: 's2', role: 'RBE', goalCount: 1, part: null}],
        remove: ['s3'],
    });
    // A slot with registrations keeps its role; its hours may move
    assert.ok('error' in planSlotChanges(existing, [{id: 's1', role: 'RBE', goalCount: 3, part: 'first'}]));
    assert.ok(!('error' in planSlotChanges(existing, [{id: 's1', role: 'BE', goalCount: 3, part: 'second'}])));
    assert.ok('error' in planSlotChanges(existing, [{id: 'other', role: 'BE', goalCount: 3}]));
    assert.ok('error' in planSlotChanges(existing, [{id: 's2', role: 'BE', goalCount: 1, part: 'second'}, {id: 's2', role: 'BE', goalCount: 1, part: 'second'}]));
    assert.ok('error' in planSlotChanges(existing, []));
});

test('leaving a slot: free before the deadline, a request after it (managers too), unless still pending', async () => {
    const {selfLeaveOutcome} = await import('./planningRules.js');
    const base = {status: 'confirmed', withdrawalRequested: false, afterDeadline: false};
    assert.equal(selfLeaveOutcome(base), 'leave');
    assert.equal(selfLeaveOutcome({...base, afterDeadline: true}), 'request');
    assert.equal(selfLeaveOutcome({...base, afterDeadline: true, status: 'pending'}), 'leave');
    assert.ok(typeof selfLeaveOutcome({...base, afterDeadline: true, withdrawalRequested: true}) === 'object');
});

test('slot hours: inside the permanence, halves for older apps, nothing for the whole permanence', async () => {
    const {resolveSlotHours} = await import('./planningRules.js');
    const event = {start: new Date('2026-12-03T19:00:00Z'), end: new Date('2026-12-03T22:00:00Z')};
    const at = (iso: string) => new Date(`2026-12-03T${iso}:00Z`);
    assert.deepEqual(resolveSlotHours(event, {startsAt: at('19:30'), endsAt: at('21:00')}),
        {startsAt: at('19:30'), endsAt: at('21:00'), part: null});
    assert.deepEqual(resolveSlotHours(event, {part: 'second'}), {startsAt: at('20:30'), endsAt: at('22:00'), part: 'second'});
    assert.deepEqual(resolveSlotHours(event, {}), {startsAt: null, endsAt: null, part: null});
    assert.deepEqual(resolveSlotHours(event, {startsAt: at('19:00'), endsAt: at('22:00')}), {startsAt: null, endsAt: null, part: null});
    assert.ok('error' in resolveSlotHours(event, {startsAt: at('18:30'), endsAt: at('21:00')}));
    assert.ok('error' in resolveSlotHours(event, {startsAt: at('21:00'), endsAt: at('22:30')}));
    assert.ok('error' in resolveSlotHours(event, {startsAt: at('21:00'), endsAt: at('20:00')}));
});

test('a planning week: Monday 0:00 to Monday 0:00, Paris time, across time changes', () => {
    // Wednesday 9 December 2026, 20:00 Paris (UTC+1)
    assert.deepEqual(planningWeek(new Date('2026-12-09T19:00:00Z')), {
        from: new Date('2026-12-06T23:00:00Z'),
        to: new Date('2026-12-13T23:00:00Z'),
    });
    // Sunday 23:30 Paris still belongs to its week
    assert.deepEqual(planningWeek(new Date('2026-12-13T22:30:00Z')).from, new Date('2026-12-06T23:00:00Z'));
    // The week of the change to summer time (Sunday 29 March 2026): 167 hours
    const march = planningWeek(new Date('2026-03-25T12:00:00Z'));
    assert.deepEqual(march, {from: new Date('2026-03-22T23:00:00Z'), to: new Date('2026-03-29T22:00:00Z')});
});

test('the weekly cap: 0 or nonsense means no limit', () => {
    assert.equal(parseWeeklyCap('3'), 3);
    for (const v of [null, undefined, '', '0', '-2', '2.5', 'abc', '99']) assert.equal(parseWeeklyCap(v), 0, String(v));
});

test('over the weekly cap: refused for oneself, confirmed by a manager for someone else', () => {
    assert.equal(capOutcome({cap: 0, alreadyThatWeek: 9, self: true, confirmed: false}), 'ok');
    assert.equal(capOutcome({cap: 2, alreadyThatWeek: 1, self: true, confirmed: false}), 'ok');
    assert.equal(capOutcome({cap: 2, alreadyThatWeek: 2, self: true, confirmed: true}), 'refused');
    assert.equal(capOutcome({cap: 2, alreadyThatWeek: 2, self: false, confirmed: false}), 'confirm');
    assert.equal(capOutcome({cap: 2, alreadyThatWeek: 3, self: false, confirmed: true}), 'ok');
});
