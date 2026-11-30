import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
    assignedEcoutes,
    DEFAULT_PREFERENCES,
    isAppPath,
    messageNotice,
    newlyAssigned,
    onDuty,
    permanencesDue,
    ticketOpenedNotice,
    THROTTLE_MS,
    Throttle,
} from './notification-rules';

const me = 'u1';
const tickets = [
    {id: 1, channelId: 'ticket-a', assignedUserId: me, statusName: 'started'},
    {id: 2, channelId: 'ticket-b', assignedUserId: 'u2', statusName: 'started'},
    {id: 3, channelId: 'ticket-c', assignedUserId: me, statusName: 'closed'},
    {id: 4, channelId: null, assignedUserId: me, statusName: 'started'},
];

test('only écoutes in progress assigned to me count', () => {
    assert.deepEqual([...assignedEcoutes(tickets, me)], [['ticket-a', 1]]);
});

test('a newly assigned écoute is announced once, unless turned off', () => {
    const before = new Map([['ticket-a', 1]]);
    const after = new Map([['ticket-a', 1], ['ticket-d', 9]]);
    const notices = newlyAssigned(before, after, DEFAULT_PREFERENCES);
    assert.equal(notices.length, 1);
    assert.equal(notices[0].path, '/app/ticket/ticket-d');
    assert.match(notices[0].body, /n°9/);
    assert.deepEqual(newlyAssigned(before, after, {...DEFAULT_PREFERENCES, ticketAssigned: false}), []);
});

test('a message is announced only from someone else, in one of my écoutes', () => {
    const mine = assignedEcoutes(tickets, me);
    assert.ok(messageNotice({channel: {id: 'ticket-a'}, author: {id: 'visitor'}}, mine, me, DEFAULT_PREFERENCES));
    assert.ok(messageNotice({channel: {id: 'ticket-a'}}, mine, me, DEFAULT_PREFERENCES), 'a visitor without author');
    assert.equal(messageNotice({channel: {id: 'ticket-a'}, author: {id: me}}, mine, me, DEFAULT_PREFERENCES), null);
    assert.equal(messageNotice({channel: {id: 'ticket-b'}, author: {id: 'x'}}, mine, me, DEFAULT_PREFERENCES), null);
    assert.equal(messageNotice({channel: {id: '1'}, author: {id: 'x'}}, mine, me, DEFAULT_PREFERENCES), null);
    assert.equal(messageNotice({channel: {id: 'ticket-a'}, author: {id: 'x'}}, mine, me, {...DEFAULT_PREFERENCES, ticketMessage: false}), null);
});

test('a notice never carries the message itself', () => {
    const notice = messageNotice({channel: {id: 'ticket-a'}, author: {id: 'v'}, content: 'secret'} as any, assignedEcoutes(tickets, me), me, DEFAULT_PREFERENCES)!;
    assert.doesNotMatch(notice.title + notice.body, /secret/);
});

test('a permanence is announced from its lead time until shortly after it starts, once', () => {
    const start = new Date('2026-11-29T20:00:00Z').getTime();
    const p = [{id: 'e1', title: 'Soir', start: new Date(start).toISOString(), end: new Date(start + 3 * 3600000).toISOString()}];
    const prefs = {...DEFAULT_PREFERENCES, permanenceLead: 15};
    assert.equal(permanencesDue(p, start - 16 * 60000, prefs, new Set()).length, 0);
    assert.match(permanencesDue(p, start - 15 * 60000, prefs, new Set())[0].body, /dans 15 min/);
    assert.match(permanencesDue(p, start + 60000, prefs, new Set())[0].body, /maintenant/);
    assert.equal(permanencesDue(p, start + 6 * 60000, prefs, new Set()).length, 0);
    assert.equal(permanencesDue(p, start - 60000, prefs, new Set(['e1'])).length, 0);
    assert.equal(permanencesDue(p, start - 60000, {...prefs, permanenceStart: false}, new Set()).length, 0);
});

test('the same notice is not repeated within a minute', () => {
    const t = new Throttle();
    assert.equal(t.allow('k', 0), true);
    assert.equal(t.allow('k', THROTTLE_MS - 1), false);
    assert.equal(t.allow('other', 1), true);
    assert.equal(t.allow('k', THROTTLE_MS), true);
});

test('only the app\'s own pages are followed', () => {
    assert.ok(isAppPath('/app/ticket/x'));
    assert.ok(isAppPath('/app'));
    assert.ok(!isAppPath('//evil.example/app'));
    assert.ok(!isAppPath('https://evil.example'));
    assert.ok(!isAppPath('/application'));
});

test('on duty only while one of my permanences is in progress', () => {
    const start = Date.parse('2026-11-29T20:00:00Z');
    const p = [{id: 'e1', title: 'Soir', start: new Date(start), end: new Date(start + 3 * 3600000)}];
    assert.equal(onDuty(p, start - 60000), false);
    assert.equal(onDuty(p, start), true);
    assert.equal(onDuty(p, start + 3600000), true);
    assert.equal(onDuty(p, start + 3 * 3600000 + 1), false);
    assert.equal(onDuty([], start), false);
});

test('a new écoute is announced to those who may assign it, on duty, unless turned off', () => {
    const event = {ticketId: 7, channelId: 'ticket-z'};
    const notice = ticketOpenedNotice(event, DEFAULT_PREFERENCES, true, true)!;
    assert.equal(notice.path, '/app/ticket/ticket-z');
    assert.match(notice.body, /n°7/);
    assert.equal(ticketOpenedNotice(event, DEFAULT_PREFERENCES, false, true), null, 'without the permission');
    assert.equal(ticketOpenedNotice(event, DEFAULT_PREFERENCES, true, false), null, 'off duty');
    assert.equal(ticketOpenedNotice(event, {...DEFAULT_PREFERENCES, ticketOpened: false}, true, true), null);
    assert.equal(ticketOpenedNotice({ticketId: 7}, DEFAULT_PREFERENCES, true, true), null, 'no channel');
});
