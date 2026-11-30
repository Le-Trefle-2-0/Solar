import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isUnread} from './unread.js';

const at = (m: number) => new Date(Date.UTC(2026, 10, 30, 20, m));

test('unread: someone else wrote after I last read', () => {
    assert.equal(isUnread({channelId: 'c', latest: null, lastRead: null}, 'me'), false);
    assert.equal(isUnread({channelId: 'c', latest: {at: at(5), userId: null}, lastRead: null}, 'me'), true);
    assert.equal(isUnread({channelId: 'c', latest: {at: at(5), userId: null}, lastRead: at(6)}, 'me'), false);
    assert.equal(isUnread({channelId: 'c', latest: {at: at(7), userId: null}, lastRead: at(6)}, 'me'), true);
    // My own latest message is not news
    assert.equal(isUnread({channelId: 'c', latest: {at: at(7), userId: 'me'}, lastRead: null}, 'me'), false);
});
