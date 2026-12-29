import assert from "node:assert/strict";
import {test} from "node:test";
import {whenLabel} from "./when-label";

const now = new Date(2026, 11, 28, 16, 0);

test("today and tomorrow by name", () => {
    assert.equal(whenLabel(new Date(2026, 11, 28, 18, 0), now), "aujourd'hui à 18:00");
    assert.equal(whenLabel(new Date(2026, 11, 29, 9, 0), now), "demain à 09:00");
});

test("another day: its date, and a single « à » before the time", () => {
    assert.equal(whenLabel(new Date(2027, 0, 4, 9, 0), now), "lundi 4 janvier à 09:00");
});
