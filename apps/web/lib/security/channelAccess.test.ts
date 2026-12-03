import test from 'node:test';
import assert from 'node:assert/strict';
import {canReadChannel, canWriteChannel, MessageInputSchema, MESSAGE_MAX_LENGTH} from './channelAccess';
import {neutralizeHtml} from './sanitize';

const base = {channelId: 'c', userId: 'u1', permissions: [] as string[], assignedUserId: null as string | null};

test('write: anyone signed in may write in the public channel', () => {
    assert.equal(canWriteChannel({...base, channelId: '1'}), true);
});

test('write: assigned volunteer needs tickets.send_message', () => {
    assert.equal(canWriteChannel({...base, assignedUserId: 'u1', permissions: ['tickets.send_message']}), true);
    assert.equal(canWriteChannel({...base, assignedUserId: 'u1'}), false);
});

test('write: not assigned and no send_message_all is refused', () => {
    assert.equal(canWriteChannel({...base, assignedUserId: 'u2', permissions: ['tickets.send_message']}), false);
    assert.equal(canWriteChannel({...base, permissions: ['tickets.send_message', 'tickets.read_all']}), false);
});

test('write (#333): an active manager writing in every écoute; a role alone, admin.sudo included, does not', () => {
    const manager = ['tickets.attribute', 'tickets.send_message_all'];
    assert.equal(canWriteChannel({...base, permissions: ['tickets.send_message_all']}), false);
    assert.equal(canWriteChannel({...base, permissions: ['admin.sudo']}), false);
    assert.equal(canWriteChannel({...base, permissions: manager, managerIds: ['someone-else']}), false);
    assert.equal(canWriteChannel({...base, permissions: manager, managerIds: ['u1']}), true);
    // The bot account carries the Discord écoutes
    assert.equal(canWriteChannel({...base, userId: 'bot_1', permissions: ['tickets.read_all', 'tickets.send_message_all']}), true);
});

test('read (#333): an écoute for its volunteer, the active managers and the trainees observing', () => {
    assert.equal(canReadChannel({...base, permissions: ['tickets.read_all']}), false);
    assert.equal(canReadChannel({...base, permissions: ['admin.sudo']}), false);
    assert.equal(canReadChannel({...base, permissions: ['tickets.attribute'], managerIds: ['u1']}), true);
    assert.equal(canReadChannel({...base, permissions: ['tickets.spectate'], spectatorIds: ['u1']}), true);
    assert.equal(canWriteChannel({...base, permissions: ['tickets.spectate'], spectatorIds: ['u1']}), false);
});

test('read: public channel or assigned', () => {
    assert.equal(canReadChannel({...base, channelId: '1'}), true);
    assert.equal(canReadChannel({...base, assignedUserId: 'u1', permissions: ['tickets.send_message']}), true);
    // Assigned, but the role no longer allows listening (#249)
    assert.equal(canReadChannel({...base, assignedUserId: 'u1'}), false);
    assert.equal(canReadChannel({...base, assignedUserId: 'u2', permissions: ['tickets.send_message']}), false);
    assert.equal(canReadChannel(base), false);
});

test('schema: accepts a normal message', () => {
    assert.equal(MessageInputSchema.safeParse({channelId: 'c', content: 'Bonjour', replyID: 3}).success, true);
    assert.equal(MessageInputSchema.safeParse({channelId: 'c', content: 'Bonjour', replyID: null}).success, true);
});

test('schema: refuses non-string, empty or oversized content', () => {
    for (const content of [undefined, '', 'x'.repeat(MESSAGE_MAX_LENGTH + 1), 42, {length: 1e9}, ['a'], {type: 'Buffer', data: [1]}]) {
        assert.equal(MessageInputSchema.safeParse({channelId: 'c', content}).success, false, JSON.stringify(content)?.slice(0, 40));
    }
});

test('schema: refuses a client-supplied author', () => {
    assert.equal(MessageInputSchema.safeParse({channelId: 'c', content: 'x', author: {id: 'victim'}}).success, false);
});

test('neutralizeHtml defuses a simple XSS payload and keeps plain text', () => {
    const out = neutralizeHtml('<img src=x onerror=alert(1)><script>alert(1)</script>');
    assert.equal(/<[a-zA-Z!/?]/.test(out), false);
    assert.equal(neutralizeHtml('a < b <3'), 'a < b <3');
    assert.equal(neutralizeHtml(out), out);
});

test('permanence channels are open to every member', () => {
    assert.equal(canReadChannel({...base, channelId: 'perm', isPermanence: true}), true);
    assert.equal(canWriteChannel({...base, channelId: 'perm', isPermanence: true}), true);
});
