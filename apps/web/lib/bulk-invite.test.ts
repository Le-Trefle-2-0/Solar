import {test} from "node:test";
import assert from "node:assert/strict";
import {guessMapping, invitees, parseCsv} from "./bulk-invite";

test("CSV: French Excel's semicolons, quotes, line breaks in a field, empty lines", () => {
    const rows = parseCsv('﻿Prénom;Nom;E-mail\r\nMarie;"Dupont; née Martin";marie@example.org\r\n\r\n"Jean ""Jo""";Petit;"jean@example.org"\n');
    assert.deepEqual(rows, [
        ["Prénom", "Nom", "E-mail"],
        ["Marie", "Dupont; née Martin", "marie@example.org"],
        ['Jean "Jo"', "Petit", "jean@example.org"],
    ]);
    assert.deepEqual(parseCsv("name,email\nA,a@b.fr"), [["name", "email"], ["A", "a@b.fr"]]);
    assert.deepEqual(parseCsv('nom\temail\n"Deux\nlignes"\tx@y.fr'), [["nom", "email"], ["Deux\nlignes", "x@y.fr"]]);
});

test("columns guessed from their titles, accents and case aside", () => {
    assert.deepEqual(guessMapping(["Prénom", "NOM", "Adresse e-mail"]), {email: 2, firstName: 0, lastName: 1, name: null});
    assert.deepEqual(guessMapping(["Nom complet", "Courriel"]), {email: 1, firstName: null, lastName: null, name: 0});
    assert.deepEqual(guessMapping(["A", "B"]), {email: null, firstName: null, lastName: null, name: null});
});

test("invitations: a name and a valid address each, no duplicates, no existing accounts", () => {
    const rows = [
        ["Prénom", "Nom", "Email"],
        ["Marie", "Dupont", "Marie@Example.org"],
        ["", "", "sans-nom@example.org"],
        ["Jean", "Petit", "pas-une-adresse"],
        ["Marie", "D.", "marie@example.org"],
        ["Léa", "Roux", "lea@example.org"],
    ];
    const {valid, rejected} = invitees(rows, {email: 2, firstName: 0, lastName: 1, name: null}, true, new Set(["lea@example.org"]));
    assert.deepEqual(valid, [{line: 2, name: "Marie Dupont", email: "marie@example.org"}]);
    assert.deepEqual(rejected.map(r => r.line), [3, 4, 5, 6]);
    assert.match(rejected[2].reason, /En double/);
    assert.match(rejected[3].reason, /déjà un compte/);
});
