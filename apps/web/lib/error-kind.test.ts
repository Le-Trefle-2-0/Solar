import {test} from "node:test";
import assert from "node:assert/strict";
import {ERROR_TEXT, errorKind, errorReference} from "./error-kind";

test("what a broken page tells: no connection, a new version, or our side", () => {
    assert.equal(errorKind(new Error("boom"), true), "failure");
    assert.equal(errorKind(new Error("boom"), false), "offline");
    assert.equal(errorKind(Object.assign(new Error("x"), {name: "ChunkLoadError"}), true), "update");
    assert.equal(errorKind(new TypeError("Failed to fetch dynamically imported module: /a.js"), true), "update");
    assert.equal(errorKind(new Error("Failed to find Server Action \"abc\""), true), "update");
    // Anything may be thrown, not only errors
    for (const thrown of [null, undefined, "text", 3, {}]) assert.equal(errorKind(thrown, true), "failure");
    for (const text of Object.values(ERROR_TEXT)) assert.ok(text.title && text.text && text.action);
});

test("the reference shown is the server's, and nothing else", () => {
    assert.equal(errorReference({digest: "2338105743"}), "2338105743");
    assert.equal(errorReference({digest: "NEXT_REDIRECT;replace;/app;307;"}), null);
    assert.equal(errorReference(new Error("secret")), null);
    assert.equal(errorReference(null), null);
});
