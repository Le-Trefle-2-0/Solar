import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_QUICK_REPLIES, parseQuickReplies} from './quickReplies.js';

test('quick replies: the defaults until set, then the saved list, cleaned', () => {
    assert.deepEqual(parseQuickReplies(null), DEFAULT_QUICK_REPLIES);
    assert.deepEqual(parseQuickReplies('not json'), DEFAULT_QUICK_REPLIES);
    assert.deepEqual(parseQuickReplies('{"a":1}'), DEFAULT_QUICK_REPLIES);
    assert.deepEqual(parseQuickReplies(JSON.stringify([' Bonjour ', '', 3, 'x'.repeat(2001), 'Merci'])), ['Bonjour', 'Merci']);
    assert.equal(parseQuickReplies(JSON.stringify(Array.from({length: 30}, (_, i) => `r${i}`))).length, 20);
    // Emptied on purpose: no quick reply
    assert.deepEqual(parseQuickReplies('[]'), []);
});
