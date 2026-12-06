import {test} from "node:test";
import assert from "node:assert/strict";
import {chatWidthIn, columnsFor, defaultLayout, move, parseLayout, spanIn, toggle} from "./live-layout";

test("layout: the default until one is saved, anything broken ignored", () => {
    assert.deepEqual(parseLayout(null), defaultLayout());
    assert.deepEqual(parseLayout("{oops"), defaultLayout());
    assert.deepEqual(parseLayout("42"), defaultLayout());
    const saved = parseLayout(JSON.stringify({
        order: ["today", "waiting", "nope", "today"], hidden: ["expected", "nope"],
        spans: {waiting: 3, free: 7, listening: 1}, chat: {hidden: true, width: 512.4},
    }));
    // Unknown widgets dropped, the others after the saved ones
    assert.deepEqual(saved.order, ["today", "waiting", "listening", "free", "transmissions", "expected"]);
    assert.deepEqual(saved.hidden, ["expected"]);
    assert.equal(saved.spans.waiting, 3);
    assert.equal(saved.spans.free, 1);
    assert.equal(saved.spans.listening, 1);
    assert.deepEqual(saved.chat, {hidden: true, width: 512});
});

test("layout: columns follow the room left, spans never exceed them", () => {
    assert.equal(columnsFor(300), 1);
    assert.equal(columnsFor(760), 2);      // 1080p laptop beside the chat
    assert.equal(columnsFor(1400), 4);     // 1440p
    assert.equal(columnsFor(3000), 6);     // 21:9 4K: at most 6
    assert.equal(spanIn(3, 2), 2);
    assert.equal(spanIn(2, 4), 2);
});

test("layout: the chat keeps its minimum and leaves the board room", () => {
    assert.equal(chatWidthIn(null, 1200), 416);
    assert.equal(chatWidthIn(100, 1200), 300);
    assert.equal(chatWidthIn(5000, 1200), 840);
    assert.equal(chatWidthIn(5000, 500), 300);
});

test("layout: moving and hiding widgets", () => {
    const l = defaultLayout();
    assert.deepEqual(move(l, "listening", -1).order.slice(0, 2), ["listening", "waiting"]);
    assert.equal(move(l, "waiting", -1), l);
    assert.deepEqual(toggle(l, "today", false).hidden, ["today"]);
    assert.deepEqual(toggle(toggle(l, "today", false), "today", true).hidden, []);
});
