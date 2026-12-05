import {test} from 'node:test';
import assert from 'node:assert/strict';
import {purgeWarning} from './channel-purge';

test('emptying a channel: says how many messages, that it is final, and what Discord keeps', () => {
    assert.equal(purgeWarning(0, 'public'), "Il n'y a aucun message à supprimer.");
    assert.match(purgeWarning(1, 'permanence'), /^Le seul message de ce salon sera supprimé, pour tout le monde\. C'est définitif\./);
    assert.match(purgeWarning(42, 'permanence'), /^Les 42 messages de ce salon seront supprimés/);
    assert.doesNotMatch(purgeWarning(42, 'permanence'), /Discord/);
    assert.match(purgeWarning(42, 'volunteers'), /relayés sur Discord y restent/);
});
