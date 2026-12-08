import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {buildSchedule, buildSummary, buildTimeline, registerPermanenceEveningRoutes, type PermanenceEveningDeps} from './permanenceEvening.js';

const MANAGER = ['tickets.attribute', 'tickets.read_all'];
const at = (min: number) => new Date(Date.UTC(2026, 11, 7, 19, min));
const permanence = {id: 'ev', start: at(0), end: at(180)};

function build(as: string | null, perms: string[], managers: string[]) {
    let read = 0;
    const deps: PermanenceEveningDeps = {
        authenticate: async () => as,
        getPermissions: async () => perms,
        managerIds: async () => managers,
        permanence: async () => permanence,
        read: async () => {
            read++;
            return {
                presences: [{userId: 'a', name: 'Camille', joinedAt: at(2), leftAt: null}, {userId: 'b', name: 'Sam', joinedAt: at(5), leftAt: at(40)}],
                managers: [{userId: 'r', name: 'Rémi', since: at(1), until: null}],
                tickets: [
                    {id: 12, createdAt: at(10), updatedAt: at(50), statusName: 'closed', volunteerName: 'Camille'},
                    {id: 13, createdAt: at(30), updatedAt: at(30), statusName: 'waiting', volunteerName: null},
                ],
                answers: [{ticketId: 12, at: at(12), name: 'Camille'}],
                slots: [{role: 'BE', startsAt: null, endsAt: null, registrations: [{userId: 'a', name: 'Camille'}, {userId: 'c', name: 'Alex'}, {userId: 'b', name: 'Sam'}]}],
            };
        },
        now: () => at(60),
    };
    const app = Fastify();
    registerPermanenceEveningRoutes(app, deps);
    return {app, reads: () => read};
}

test('the evening is for the active managers only, like the board', async () => {
    assert.equal((await build(null, MANAGER, ['r']).app.inject('/v1/permanence/evening')).statusCode, 401);
    for (const [perms, managers] of [[MANAGER, ['other']], [['admin.sudo'], []]] as const) {
        const {app, reads} = build('r', [...perms], [...managers]);
        assert.equal((await app.inject('/v1/permanence/evening')).statusCode, 403);
        assert.equal(reads(), 0);
    }
});

test('timeline: newest first, each kind, the écoutes by reference only', async () => {
    const res = await build('r', MANAGER, ['r']).app.inject('/v1/permanence/evening');
    assert.equal(res.statusCode, 200);
    const {timeline, schedule, summary} = res.json();
    assert.deepEqual(summary, {opened: 2, answered: 1, ended: 1, transmitted: 0, averageWaitMs: 2 * 60_000, longestWaitMs: 2 * 60_000, team: 2});
    assert.deepEqual(timeline.map((t: any) => [t.kind, t.name, t.reference]), [
        ['ended', 'Camille', '00012'],
        ['left', 'Sam', null],
        ['opened', null, '00013'],
        ['answered', 'Camille', '00012'],
        ['opened', null, '00012'],
        ['arrived', 'Sam', null],
        ['arrived', 'Camille', null],
        ['manager', 'Rémi', null],
    ]);
    // Who comes when: there, expected, gone
    assert.deepEqual(schedule.map((s: any) => [s.name, s.state]), [['Alex', 'expected'], ['Camille', 'present'], ['Sam', 'left']]);
    assert.equal(schedule[0].startsAt, permanence.start.toISOString());
});

test('timeline: nothing before the permanence (less the early join) nor in the future', () => {
    const items = buildTimeline({
        since: at(-30), now: at(60), managers: [], answers: [],
        presences: [{userId: 'a', name: 'A', joinedAt: at(-40), leftAt: at(90)}],
        tickets: [{id: 1, createdAt: at(-10), updatedAt: at(20), statusName: 'commented', volunteerName: 'A'}],
    });
    assert.deepEqual(items.map(i => i.kind), ['transmitted', 'opened']);
});

test('schedule: a slot with its own hours keeps them', () => {
    const items = buildSchedule({
        permanence,
        presences: [],
        slots: [{role: 'RBE', startsAt: at(60), endsAt: at(120), registrations: [{userId: 'x', name: 'X'}]}],
    });
    assert.deepEqual(items, [{userId: 'x', name: 'X', role: 'RBE', startsAt: at(60).toISOString(), endsAt: at(120).toISOString(), state: 'expected'}]);
});

test('summary: counted on everything since the start, the first answer of the team giving the wait', () => {
    const s = buildSummary({
        since: at(-30),
        presences: [{userId: 'a', name: 'A', joinedAt: at(0), leftAt: at(10)}, {userId: 'a', name: 'A', joinedAt: at(20), leftAt: null}],
        tickets: [
            // Opened before: not counted as opened, but ended and written up tonight
            {id: 1, createdAt: at(-60), updatedAt: at(20), statusName: 'commented', volunteerName: 'A'},
            {id: 2, createdAt: at(0), updatedAt: at(5), statusName: 'started', volunteerName: 'A'},
            {id: 3, createdAt: at(10), updatedAt: at(10), statusName: 'started', volunteerName: 'A'},
            {id: 4, createdAt: at(15), updatedAt: at(15), statusName: 'waiting', volunteerName: null},
        ],
        answers: [{ticketId: 2, at: at(4), name: 'A'}, {ticketId: 3, at: at(20), name: 'A'}, {ticketId: 3, at: at(11), name: 'B'}],
    });
    assert.deepEqual(s, {opened: 3, answered: 2, ended: 1, transmitted: 1, averageWaitMs: 2.5 * 60_000, longestWaitMs: 4 * 60_000, team: 1});
    assert.equal(buildSummary({since: at(0), presences: [], tickets: [], answers: []}).averageWaitMs, null);
});
