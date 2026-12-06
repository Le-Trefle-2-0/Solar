import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mentionedIds, messagePreview, PREVIEW_MAX} from './mentions.js';

test('a notice\'s preview: mentions as names, one line, cut', () => {
    const names = new Map([['u1', 'Juliette'], ['u2', 'Paul']]);
    assert.deepEqual(mentionedIds('<@u1> et <@u2>, <@u1>'), ['u1', 'u2']);
    assert.equal(messagePreview('<@u1> tu peux\n\n  regarder ?', names), '@Juliette tu peux regarder ?');
    assert.equal(messagePreview('Salut <@inconnu>', names), 'Salut @membre');
    const long = messagePreview('a'.repeat(500), names);
    assert.equal(long.length, PREVIEW_MAX);
    assert.ok(long.endsWith('…'));
});
