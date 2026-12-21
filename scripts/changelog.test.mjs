import {test} from 'node:test';
import assert from 'node:assert/strict';
import {problems, releaseNotes, template} from './changelog.mjs';

const ready = `# Solar 1.1.0

La version de la bascule des écoutes sur Solar.

## Nouveautés

- **Rouvrir une permanence** : une permanence fermée trop tôt peut repartir jusqu'à sa fin prévue.

## Corrections

- Les messages supprimés disparaissent aussi sur Discord.
`;

test('a written changelog is ready', () => {
    assert.deepEqual(problems('1.1.0', ready), []);
    assert.deepEqual(problems('1.1.0', ready.replace(/\n/g, '\r\n')), []);
});

test('a missing changelog says how to start it', () => {
    const [only] = problems('1.1.0', null);
    assert.match(only, /changelog\/1\.1\.0\.md n'existe pas/);
    assert.match(only, /template 1\.1\.0/);
});

test('the template is not ready until it is written', () => {
    const found = problems('1.1.0', template('1.1.0'));
    assert.ok(found.some(p => p.includes('À ÉCRIRE')));
    assert.ok(found.some(p => p.includes('lignes du modèle')));
    // But its form is right: once written, nothing else is missing
    const written = template('1.1.0')
        .replace(/<!-- À ÉCRIRE[^>]*-->/, 'Une version pour les bénévoles.')
        .replace('**Nom de la fonction** : ce qu\'elle permet, en une phrase, avec les mots des bénévoles.', '**Rouvrir** : oui.')
        .replace('Ce qui ne marchait pas et marche maintenant.', 'Un bouton.');
    assert.deepEqual(problems('1.1.0', written), []);
});

test('the title names the version, sections are known, there is something listed', () => {
    assert.ok(problems('1.2.0', ready).some(p => p.includes('« # Solar 1.2.0 »')));
    assert.ok(problems('1.1.0', ready.replace('## Corrections', '## Divers')).some(p => p.includes('« Divers »')));
    assert.ok(problems('1.1.0', '# Solar 1.1.0\n\nRien.\n').some(p => p.includes('Aucune nouveauté')));
    assert.ok(problems('1.1.0', `${ready}\n# Autre titre\n`).some(p => p.includes('Un seul titre')));
});

test('the release notes are the text without its title', () => {
    const notes = releaseNotes(ready);
    assert.ok(notes.startsWith('La version de la bascule'));
    assert.ok(!notes.includes('# Solar'));
    assert.ok(notes.endsWith('Discord.\n'));
});
