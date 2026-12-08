import {test} from "node:test";
import assert from "node:assert/strict";
import {CONFIRM_LINK_MS, confirmedEmail, confirmLinkParams} from "./newsletterConfirm";

const secret = "test-secret";

test("the link confirms its own address only", () => {
    const {e, x, s} = confirmLinkParams("a@example.org", 0, secret);
    assert.equal(confirmedEmail(e, x, s, 1, secret), "a@example.org");
    const other = Buffer.from("b@example.org").toString("base64url");
    assert.equal(confirmedEmail(other, x, s, 1, secret), null);
    assert.equal(confirmedEmail(e, String(Number(x) + 1), s, 1, secret), null);
    assert.equal(confirmedEmail(e, x, s, 1, "other-secret"), null);
});

test("an expired link confirms nothing", () => {
    const {e, x, s} = confirmLinkParams("a@example.org", 0, secret);
    assert.equal(confirmedEmail(e, x, s, CONFIRM_LINK_MS + 1, secret), null);
});
