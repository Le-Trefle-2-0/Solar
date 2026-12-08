import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gapsOf, gapStage, planningGapNotice, reinforcementNotice, reinforcementWanted, transmissionNotice, transmissionStage} from './pushReminders.js';
import {DESKTOP_FRESH_MS, desktopOpen} from './push.js';

const MIN = 60_000;
const HOUR = 60 * MIN;

test('transmission: reminded after 30 minutes, then after a day', () => {
    assert.equal(transmissionStage(0, 29 * MIN), null);
    assert.equal(transmissionStage(0, 30 * MIN), '30m');
    assert.equal(transmissionStage(0, 23 * HOUR), '30m');
    assert.equal(transmissionStage(0, 24 * HOUR), '24h');
});

test('transmission notice: names the écoute, never its content, opens the form', () => {
    const n = transmissionNotice(42, 'c1', '30m');
    assert.match(n.body, /n°00042/);
    assert.deepEqual(n.data, {kind: 'transmission', channelId: 'c1'});
    assert.equal(n.categoryId, 'transmission');
    assert.match(transmissionNotice(42, 'c1', '24h').body, /toujours/);
});

test('planning gaps: 48 hours ahead, then 12 hours ahead, none once started', () => {
    assert.equal(gapStage(49 * HOUR, 0), null);
    assert.equal(gapStage(48 * HOUR, 0), '48h');
    assert.equal(gapStage(13 * HOUR, 0), '48h');
    assert.equal(gapStage(12 * HOUR, 0), '12h');
    assert.equal(gapStage(0, 0), null);
});

test('planning gaps: missing volunteers add up by role, full slots are left out', () => {
    assert.deepEqual(gapsOf([
        {role: 'Écoutant', goal: 3, filled: 1},
        {role: 'Écoutant', goal: 2, filled: 1},
        {role: 'Référent', goal: 1, filled: 1},
        {role: 'Accueil', goal: 1, filled: 4},
    ]), [{role: 'Écoutant', missing: 3}]);
    assert.deepEqual(gapsOf([{role: 'Référent', goal: 1, filled: 1}]), []);
});

test('desktop app: counts as open for three minutes after its last sign of life', () => {
    const now = Date.parse('2026-12-02T20:00:00Z');
    assert.equal(desktopOpen(null, now), false);
    assert.equal(desktopOpen(new Date(now - MIN), now), true);
    assert.equal(desktopOpen(new Date(now - DESKTOP_FRESH_MS), now), false);
});

test('reinforcement: off, paused or on again once the pause is over', () => {
    const now = Date.parse('2026-12-02T20:00:00Z');
    assert.equal(reinforcementWanted({reinforcementCalls: true, reinforcementPausedUntil: null}, now), true);
    assert.equal(reinforcementWanted({reinforcementCalls: false, reinforcementPausedUntil: null}, now), false);
    assert.equal(reinforcementWanted({reinforcementCalls: true, reinforcementPausedUntil: new Date(now + HOUR)}, now), false);
    assert.equal(reinforcementWanted({reinforcementCalls: true, reinforcementPausedUntil: new Date(now - 1)}, now), true);
});

test('voice reinforcement: only for those available for one, and not paused', () => {
    const now = Date.parse('2026-12-08T20:00:00Z');
    const on = {reinforcementCalls: true, reinforcementPausedUntil: null};
    assert.equal(reinforcementWanted(on, now, 'voice'), false);
    assert.equal(reinforcementWanted({...on, reinforcementVoice: true}, now, 'voice'), true);
    assert.equal(reinforcementWanted({...on, reinforcementVoice: true}, now, 'classic'), true);
    assert.equal(reinforcementWanted({...on, reinforcementCalls: false, reinforcementVoice: true}, now, 'voice'), false);
    assert.equal(reinforcementWanted({...on, reinforcementVoice: true, reinforcementPausedUntil: new Date(now + 1)}, now, 'voice'), false);
});

test('voice reinforcement notice: says it is a voice one', () => {
    const notice = reinforcementNotice({id: 'e1', title: 'Soirée'}, 2, 'voice');
    assert.equal(notice.title, 'Renfort vocal demandé');
    assert.match(notice.body, /écoutes vocales : 2 écoutes attendent\./);
    assert.deepEqual(notice.data, {kind: 'reinforcement', eventId: 'e1', voice: true});
    assert.notEqual(notice.key, reinforcementNotice({id: 'e1', title: 'Soirée'}, 2).key);
});

test('reinforcement notice: the permanence and the queue, opening the app on it', () => {
    assert.equal(reinforcementNotice({id: 'e1', title: 'Soirée'}, 0).body, 'La permanence « Soirée » manque de bénévoles. Pouvez-vous la rejoindre ?');
    assert.match(reinforcementNotice({id: 'e1', title: 'Soirée'}, 3).body, /: 3 écoutes attendent\./);
    assert.deepEqual(reinforcementNotice({id: 'e1', title: 'Soirée'}, 1).data, {kind: 'reinforcement', eventId: 'e1'});
});

test('planning gap notice: the permanence, its day and what is missing', () => {
    const n = planningGapNotice({id: 'e1', title: 'Soirée', start: new Date('2026-12-03T19:00:00Z')}, [{role: 'Écoutant', missing: 2}]);
    assert.match(n.body, /« Soirée », jeudi 3.* 20:00 : il manque 2 Écoutant\./);
    assert.deepEqual(n.data, {kind: 'planning', eventId: 'e1'});
});
