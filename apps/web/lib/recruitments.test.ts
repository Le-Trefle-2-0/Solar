import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openingWarning, waitingLabel} from './recruitments';

test('waiting people: none, one, several', () => {
    assert.equal(waitingLabel(0), "Personne n'attend l'ouverture");
    assert.equal(waitingLabel(1), "1 personne attend l'ouverture");
    assert.equal(waitingLabel(12), "12 personnes attendent l'ouverture");
});

test('opening warning: says how many reminder e-mails will go out', () => {
    assert.match(openingWarning(0), /aucun e-mail/);
    assert.match(openingWarning(1), /^1 personne .* recevra aussitôt un e-mail/);
    assert.match(openingWarning(3), /^3 personnes .* recevront aussitôt un e-mail/);
});
