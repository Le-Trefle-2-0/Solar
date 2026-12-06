import {test} from "node:test";
import assert from "node:assert/strict";
import {cleanPseudo, isValidPseudo, PSEUDO_MAX} from "./pseudo";

test("a pseudo may be empty, with spaces, accents and emoji, as on Discord", () => {
    for (const pseudo of ["", "Juliette", "Jean-Éric ✨", "la team du soir", "a"]) assert.ok(isValidPseudo(pseudo), pseudo);
});

test("too long, a line break or the mention syntax are refused", () => {
    assert.ok(isValidPseudo("x".repeat(PSEUDO_MAX)));
    assert.equal(isValidPseudo("x".repeat(PSEUDO_MAX + 1)), false);
    assert.equal(isValidPseudo("deux\nlignes"), false);
    assert.equal(isValidPseudo("<@abc>"), false);
});

test("stored trimmed, spaces collapsed", () => {
    assert.equal(cleanPseudo("  Jean   Éric \t"), "Jean Éric");
    assert.equal(cleanPseudo("   "), "");
    assert.equal(cleanPseudo(undefined), "");
});
