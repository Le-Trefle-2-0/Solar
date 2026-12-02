import {test} from "node:test";
import assert from "node:assert/strict";
import {mentionedIds, mentionQuery, mentionsToText, withMentionTokens} from "./mentions";

test("picked names become tokens, longest first, and read back as names", () => {
    const picked = new Map([["Marie", "u1"], ["Marie Claire", "u2"]]);
    const stored = withMentionTokens("Salut @Marie Claire et @Marie !", picked);
    assert.equal(stored, "Salut <@u2> et <@u1> !");
    assert.deepEqual(mentionedIds(stored + " <@u1>"), ["u2", "u1"]);
    assert.equal(mentionsToText(stored, new Map([["u1", "Marie"]])), "Salut @membre et @Marie !");
});

test("the query being typed before the caret", () => {
    assert.equal(mentionQuery("Bonjour @Ma"), "Ma");
    assert.equal(mentionQuery("@"), "");
    assert.equal(mentionQuery("mail@example"), null);
    assert.equal(mentionQuery("Bonjour @Marie "), null);
});
