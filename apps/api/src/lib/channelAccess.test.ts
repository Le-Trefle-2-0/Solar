import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canReadChannel, canWriteChannel} from './channelAccess.js';

const base = {channelId: 'c', userId: 'u1', permissions: [] as string[], assignedUserId: null as string | null};

test('channel read: public channel, read_all or assigned', () => {
    assert.equal(canReadChannel({...base, channelId: '1'}), true);
    assert.equal(canReadChannel({...base, permissions: ['tickets.read_all']}), true);
    assert.equal(canReadChannel({...base, assignedUserId: 'u1', permissions: ['tickets.send_message']}), true);
    // Assigned, but the role no longer allows listening (#249)
    assert.equal(canReadChannel({...base, assignedUserId: 'u1'}), false);
    assert.equal(canReadChannel({...base, assignedUserId: 'u2', permissions: ['tickets.send_message']}), false);
    assert.equal(canReadChannel(base), false);
});

test('channel write (#217): public channel, send_message_all, or assigned with send_message', () => {
    assert.equal(canWriteChannel({...base, channelId: '1'}), true);
    assert.equal(canWriteChannel({...base, permissions: ['tickets.send_message_all']}), true);
    assert.equal(canWriteChannel({...base, permissions: ['admin.sudo']}), true);
    assert.equal(canWriteChannel({...base, assignedUserId: 'u1', permissions: ['tickets.send_message']}), true);
    assert.equal(canWriteChannel({...base, assignedUserId: 'u1'}), false);
    assert.equal(canWriteChannel({...base, assignedUserId: 'u2', permissions: ['tickets.send_message']}), false);
    // Reading everything does not mean writing everywhere
    assert.equal(canWriteChannel({...base, permissions: ['tickets.read_all']}), false);
});

test('permanence channels: read and write for every member, no permission or sign-up needed', () => {
    assert.equal(canReadChannel({...base, channelId: 'perm', isPermanence: true}), true);
    assert.equal(canWriteChannel({...base, channelId: 'perm', isPermanence: true}), true);
});

test('direct messages: only their two members, whatever the permissions', async () => {
    const {describeChannel} = await import('./channelAccess.js');
    const noTicket = async () => null;
    const notPermanence = async () => false;
    const described = await describeChannel('dm-abc', noTicket, notPermanence, async () => ['u1', 'u2']);
    assert.deepEqual(described.participantIds, ['u1', 'u2']);
    const dm = {channelId: 'dm-abc', permissions: [] as string[], ...described};
    assert.equal(canReadChannel({...dm, userId: 'u1'}), true);
    assert.equal(canWriteChannel({...dm, userId: 'u2'}), true);
    // Reading every écoute, or every permission, opens no one else's conversation
    for (const permissions of [['tickets.read_all', 'tickets.send_message_all'], ['admin.sudo']]) {
        assert.equal(canReadChannel({...dm, userId: 'u3', permissions}), false);
        assert.equal(canWriteChannel({...dm, userId: 'u3', permissions}), false);
    }
    // No conversation behind the id: no one
    const missing = await describeChannel('dm-none', noTicket, notPermanence, async () => []);
    assert.equal(canReadChannel({channelId: 'dm-none', userId: 'u1', permissions: ['admin.sudo'], ...missing}), false);
    // Other channels are not looked up as conversations
    let looked = false;
    await describeChannel('perm', noTicket, async () => true, async () => {
        looked = true;
        return [];
    });
    assert.equal(looked, false);
});
