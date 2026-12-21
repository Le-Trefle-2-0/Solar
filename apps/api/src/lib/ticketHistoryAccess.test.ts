import {test} from 'node:test';
import assert from 'node:assert/strict';
import {managedSpans, mayOpenEndedTicket, type HistoryViewer} from './ticketHistoryAccess.js';

const at = (h: number) => new Date(Date.UTC(2026, 11, 10, h));
const ticket = {assignedUserId: 'v', createdAt: at(20), updatedAt: at(21)};
const viewer = (over: Partial<HistoryViewer> = {}): HistoryViewer => ({userId: 'admin', isOwner: false, managed: [], ...over});

test('history: an admin who took no part in an écoute does not see it', () => {
    assert.equal(mayOpenEndedTicket(viewer(), ticket), false);
});

test('history: the owner sees every écoute', () => {
    assert.equal(mayOpenEndedTicket(viewer({isOwner: true}), ticket), true);
});

test('history: its volunteer sees it', () => {
    assert.equal(mayOpenEndedTicket(viewer({userId: 'v'}), ticket), true);
    assert.equal(mayOpenEndedTicket(viewer({userId: 'v'}), {...ticket, assignedUserId: null}), false);
});

test('history: an active manager while it ran sees it, not one before or after', () => {
    assert.equal(mayOpenEndedTicket(viewer({managed: [{from: at(19), to: at(20)}]}), ticket), true);
    assert.equal(mayOpenEndedTicket(viewer({managed: [{from: at(21), to: at(23)}]}), ticket), true);
    assert.equal(mayOpenEndedTicket(viewer({managed: [{from: at(16), to: at(19)}]}), ticket), false);
    assert.equal(mayOpenEndedTicket(viewer({managed: [{from: at(22), to: at(23)}]}), ticket), false);
});

test('managed spans: an open role ends with its permanence, never after now', () => {
    const now = at(23);
    const [closed, ended, running] = managedSpans([
        {since: at(18), until: at(19), event: {end: at(22)}},
        {since: at(18), until: null, event: {end: at(22)}},
        {since: at(22), until: null, event: {end: at(26)}},
    ], now);
    assert.deepEqual(closed, {from: at(18), to: at(19)});
    assert.deepEqual(ended, {from: at(18), to: at(22)});
    assert.deepEqual(running, {from: at(22), to: now});
});
