import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
    doNotDisturb, expoMessages, goneTokens, mayAnswerReinforcement, permanenceNotice, PushThrottle, reminderDue, THROTTLE_MS,
    ticketAssignedNotice, ticketMessageNotice, ticketOpenedNotice,
} from './push.js';

test('notices name the écoute, never its content, and open it', () => {
    const n = ticketMessageNotice(42, 'c1');
    assert.equal(n.body, "Nouveau message dans l'écoute n°00042.");
    assert.deepEqual(n.data, {kind: 'ticket', channelId: 'c1'});
    assert.equal(ticketAssignedNotice(7, 'c2').title, 'Nouvelle écoute attribuée');
    assert.equal(ticketOpenedNotice(undefined, 'c3').body, "Une écoute attend d'être attribuée.");
    assert.equal(ticketOpenedNotice(3, 'c3').body, "L'écoute n°00003 attend d'être attribuée.");
});

test('permanence reminder: due from the lead until five minutes after the start', () => {
    const start = new Date('2026-11-29T20:00:00Z');
    const t = start.getTime();
    assert.equal(reminderDue(start, 15, t - 16 * 60_000), false);
    assert.equal(reminderDue(start, 15, t - 15 * 60_000), true);
    assert.equal(reminderDue(start, 0, t), true);
    assert.equal(reminderDue(start, 15, t + 6 * 60_000), false);
    assert.match(permanenceNotice({id: 'e1', title: 'Soir', start}, t - 10 * 60_000).body, /commence dans 10 min/);
    assert.match(permanenceNotice({id: 'e1', title: 'Soir', start}, t).body, /commence maintenant/);
});

test('one message per phone, grouped by écoute; gone phones are found', () => {
    const sent = expoMessages(['ExponentPushToken[a]', 'ExponentPushToken[b]'], ticketMessageNotice(1, 'c1'));
    assert.equal(sent.length, 2);
    assert.equal(sent[0].threadId, 'message:c1');
    assert.deepEqual(goneTokens(sent, [{status: 'ok'}, {status: 'error', details: {error: 'DeviceNotRegistered'}}]), ['ExponentPushToken[b]']);
    assert.deepEqual(goneTokens(sent, [{status: 'error', details: {error: 'MessageRateExceeded'}}]), []);
});

test('a busy écoute pushes once a minute at most', () => {
    const throttle = new PushThrottle();
    assert.equal(throttle.allow('u:message:c1', 0), true);
    assert.equal(throttle.allow('u:message:c1', THROTTLE_MS - 1), false);
    assert.equal(throttle.allow('v:message:c1', 1), true);
    assert.equal(throttle.allow('u:message:c1', THROTTLE_MS), true);
});

test('ne pas déranger: only while its time runs, and only that status', () => {
    const now = Date.parse('2026-12-03T10:00:00Z');
    assert.equal(doNotDisturb('dnd', new Date(now + 60_000), now), true);
    assert.equal(doNotDisturb('dnd', new Date(now - 1), now), false);
    assert.equal(doNotDisturb('dnd', null, now), false);
    assert.equal(doNotDisturb('idle', new Date(now + 60_000), now), false);
    assert.equal(doNotDisturb(null, null, now), false);
});

test('reinforcement: who a call may reach, a voice one only those who may take voice écoutes', () => {
    const volunteer = ['tickets.send_message', 'tickets.launch_voice'];
    const noVoice = ['tickets.send_message'];
    const trainee = ['tickets.spectate'];
    assert.equal(mayAnswerReinforcement(volunteer, 'classic'), true);
    assert.equal(mayAnswerReinforcement(volunteer, 'voice'), true);
    assert.equal(mayAnswerReinforcement(noVoice, 'classic'), true);
    assert.equal(mayAnswerReinforcement(noVoice, 'voice'), false);
    assert.equal(mayAnswerReinforcement(trainee, 'classic'), false);
    assert.equal(mayAnswerReinforcement(trainee, 'voice'), false);
    assert.equal(mayAnswerReinforcement(['admin.sudo'], 'voice'), true);
});
