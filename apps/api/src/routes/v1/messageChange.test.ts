import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mayChangeMessage, type MessageChangeDeps} from './message.js';

/**
 * Channel "1" is open to every member, "t1" an écoute, "dm-a-b" a direct conversation;
 * `reads` lists the channels the caller may read (and write in).
 */
function deps(perms: string[], reads: string[]): MessageChangeDeps {
    return {
        getAccess: async (_userId, channelId) => ({read: reads.includes(channelId), write: reads.includes(channelId)}),
        getPermissions: async () => perms,
        isOpenChannel: async channelId => channelId === '1',
    };
}

const open = {userId: 'other', channelId: '1', ticketId: null};
const ecoute = {userId: 'other', channelId: 't1', ticketId: 7};
const dm = {userId: 'other', channelId: 'dm-a-b', ticketId: null};
const all = ['1', 't1', 'dm-a-b'];

test('messages.delete: deletes any message of a channel its holder reads, écoutes and conversations included', async () => {
    const d = deps(['messages.delete'], all);
    for (const m of [open, ecoute, dm]) assert.equal(await mayChangeMessage('me', m, 'delete', d), true, m.channelId);
    // admin.sudo stands for it
    assert.equal(await mayChangeMessage('me', ecoute, 'delete', deps(['admin.sudo'], all)), true);
});

test('messages.delete never edits another member\'s message', async () => {
    const d = deps(['messages.delete'], all);
    for (const m of [open, ecoute, dm]) assert.equal(await mayChangeMessage('me', m, 'edit', d), false, m.channelId);
});

test('messages.delete opens no écoute nor conversation the holder cannot read', async () => {
    const d = deps(['messages.delete'], ['1']);
    assert.equal(await mayChangeMessage('me', ecoute, 'delete', d), false);
    assert.equal(await mayChangeMessage('me', dm, 'delete', d), false);
    assert.equal(await mayChangeMessage('me', open, 'delete', d), true);
});

test('messages.manage: open channels only, never an écoute nor a direct conversation', async () => {
    const d = deps(['messages.manage'], all);
    assert.equal(await mayChangeMessage('me', open, 'delete', d), true);
    assert.equal(await mayChangeMessage('me', open, 'edit', d), true);
    for (const m of [ecoute, dm]) {
        assert.equal(await mayChangeMessage('me', m, 'delete', d), false, m.channelId);
        assert.equal(await mayChangeMessage('me', m, 'edit', d), false, m.channelId);
    }
});

test('without a permission: the author only, while they may write in the channel', async () => {
    const d = deps([], all);
    for (const m of [open, ecoute, dm]) {
        assert.equal(await mayChangeMessage('me', m, 'delete', d), false, m.channelId);
        assert.equal(await mayChangeMessage('me', {...m, userId: 'me'}, 'edit', d), true, m.channelId);
        assert.equal(await mayChangeMessage('me', {...m, userId: 'me'}, 'delete', d), true, m.channelId);
    }
    // Taken off the écoute: no longer
    const off = deps([], ['1']);
    assert.equal(await mayChangeMessage('me', {...ecoute, userId: 'me'}, 'edit', off), false);
    assert.equal(await mayChangeMessage('me', {...ecoute, userId: 'me'}, 'delete', off), false);
});
