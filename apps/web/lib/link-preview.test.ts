import assert from "node:assert/strict";
import {test} from "node:test";
import {previewableLinks} from "./link-preview";

const links = (text: string) => previewableLinks(text, "letrefle.org");

test("the links of a message, each once, without the punctuation around them", () => {
    assert.deepEqual(links("Voir https://a.org/x. Et (https://b.org/y), puis https://a.org/x !"), ["https://a.org/x", "https://b.org/y"]);
    assert.deepEqual(links("https://fr.wikipedia.org/wiki/Solar_(film)"), ["https://fr.wikipedia.org/wiki/Solar_(film)"]);
    assert.deepEqual(links("rien ici, ni http:// là"), []);
});

test("three at most; none for Solar's own private pages", () => {
    assert.equal(links("https://a.org https://b.org https://c.org https://d.org").length, 3);
    assert.deepEqual(links("https://letrefle.org/app/ticket/1 https://letrefle.org/auth/reset-password?token=x https://letrefle.org/don"), ["https://letrefle.org/don"]);
    assert.deepEqual(links("https://user:secret@a.org http://localhost:3000/x"), []);
});
