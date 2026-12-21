import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canAccessTicket, canReadChannel, canWriteChannel} from './channelAccess.js';
import {withOwner} from './activeManagers.js';

const base = {channelId: 'c', userId: 'u1', permissions: [] as string[], assignedUserId: null as string | null};
const MANAGER = ['tickets.attribute', 'tickets.read_all', 'tickets.send_message_all', 'tickets.send_message'];

test('channel read: public channel, or the people of the écoute (#333)', () => {
    assert.equal(canReadChannel({...base, channelId: '1'}), true);
    assert.equal(canReadChannel({...base, assignedUserId: 'u1', permissions: ['tickets.send_message']}), true);
    // Assigned, but the role no longer allows listening (#249)
    assert.equal(canReadChannel({...base, assignedUserId: 'u1'}), false);
    assert.equal(canReadChannel({...base, assignedUserId: 'u2', permissions: ['tickets.send_message']}), false);
    assert.equal(canReadChannel(base), false);
});

test('#333: no permission opens an écoute, not even admin.sudo; the active managers do', () => {
    for (const permissions of [['tickets.read_all'], MANAGER, ['admin.sudo']]) {
        assert.equal(canReadChannel({...base, permissions}), false, permissions.join());
        assert.equal(canWriteChannel({...base, permissions}), false, permissions.join());
        assert.equal(canAccessTicket(permissions, 'u2', 'u1', []), false, permissions.join());
    }
    // A manager registered as a listener is a listener: another manager is the active one
    assert.equal(canReadChannel({...base, permissions: MANAGER, managerIds: ['u9']}), false);
    // The active manager (#334)
    assert.equal(canReadChannel({...base, permissions: MANAGER, managerIds: ['u1']}), true);
    assert.equal(canWriteChannel({...base, permissions: MANAGER, managerIds: ['u1']}), true);
    assert.equal(canAccessTicket(MANAGER, 'u2', 'u1', ['u1']), true);
    // Active, but the role no longer lets them assign écoutes
    assert.equal(canReadChannel({...base, permissions: ['tickets.read_all'], managerIds: ['u1']}), false);
    // admin.sudo holds every permission: active manager when they took the role, as decided
    assert.equal(canReadChannel({...base, permissions: ['admin.sudo'], managerIds: ['u1']}), true);
});

test('#333: the bot account carries the Discord écoutes, no one else through tickets.read_all', () => {
    const bot = {...base, userId: 'bot_1', permissions: ['tickets.open', 'tickets.close', 'tickets.read_all', 'tickets.send_message_all']};
    assert.equal(canReadChannel(bot), true);
    assert.equal(canWriteChannel(bot), true);
    assert.equal(canAccessTicket(bot.permissions, null, 'bot_1', []), true);
    assert.equal(canReadChannel({...bot, userId: 'u1'}), false);
});

test('channel write (#217): public channel, an active manager with send_message_all, or assigned with send_message', () => {
    assert.equal(canWriteChannel({...base, channelId: '1'}), true);
    assert.equal(canWriteChannel({...base, permissions: ['tickets.send_message_all']}), false);
    assert.equal(canWriteChannel({...base, assignedUserId: 'u1', permissions: ['tickets.send_message']}), true);
    assert.equal(canWriteChannel({...base, assignedUserId: 'u1'}), false);
    assert.equal(canWriteChannel({...base, assignedUserId: 'u2', permissions: ['tickets.send_message']}), false);
    // An active manager reads every écoute; writing in them needs send_message_all too
    assert.equal(canWriteChannel({...base, permissions: ['tickets.attribute'], managerIds: ['u1']}), false);
    assert.equal(canReadChannel({...base, permissions: ['tickets.attribute'], managerIds: ['u1']}), true);
});

test('trainees in watch mode read, never write, never act on the écoute (#335)', () => {
    const trainee = {...base, permissions: ['tickets.spectate'], spectatorIds: ['u1']};
    assert.equal(canReadChannel(trainee), true);
    assert.equal(canWriteChannel(trainee), false);
    assert.equal(canAccessTicket(trainee.permissions, 'u2', 'u1', []), false);
    assert.equal(canReadChannel({...trainee, permissions: []}), false);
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

test('the owner joins the overseers of every live écoute (ecouteOverseerIds)', () => {
    assert.deepEqual(withOwner(['ref'], 'owner'), ['ref', 'owner']);
    assert.deepEqual(withOwner(['owner'], 'owner'), ['owner']);
    assert.deepEqual(withOwner([], null), []);
    const owner = {...base, userId: 'owner', permissions: MANAGER, assignedUserId: 'vol', managerIds: withOwner(['ref'], 'owner')};
    assert.equal(canReadChannel(owner), true);
    assert.equal(canAccessTicket(MANAGER, 'vol', 'owner', owner.managerIds), true);
});
