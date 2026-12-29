import assert from "node:assert/strict";
import {test} from "node:test";
import {addUses, emojiIn, type EmojiUsage, FREQUENT_COUNT, frequentEmoji, readUsage, USUAL_EMOJI, writeUsage} from "./emoji-usage";

const DAY = 86_400_000;
const none = readUsage(null);

test("the usual emoji first, then the member's own ahead of them", () => {
    assert.deepEqual(frequentEmoji(none), USUAL_EMOJI);
    const mine = addUses(addUses(none, ["🦄", "🍕"]), ["🍕"]);
    assert.deepEqual(frequentEmoji(mine).slice(0, 3), ["🍕", "🦄", "👍"]);
    assert.equal(frequentEmoji(mine).length, FREQUENT_COUNT);
    assert.equal(new Set(frequentEmoji(addUses(mine, ["👍"]))).size, FREQUENT_COUNT);
});

test("habits change: old uses weigh less", () => {
    let usage: EmojiUsage = none;
    for (let i = 0; i < 5; i++) usage = addUses(usage, ["🎄"], 0);
    usage = addUses(addUses(usage, ["🌞"], 120 * DAY), ["🌞"], 120 * DAY);
    assert.equal(frequentEmoji(usage, 120 * DAY)[0], "🌞");
});

test("stored and read back; damaged values are ignored", () => {
    const usage = addUses(none, ["👍", "🦄"], 40 * DAY);
    assert.deepEqual(readUsage(JSON.parse(JSON.stringify(writeUsage(usage, 40 * DAY)))), usage);
    for (const bad of [null, 5, "x", [], {used: 3}, {used: [1, ["👍"], [2, 1, 1], ["👍", "a", 1], ["x".repeat(99), 1, 1]]}]) assert.deepEqual(Object.keys(readUsage(bad)), []);
    assert.deepEqual(Object.keys(readUsage({used: [["__proto__", 1, 1]]})), ["__proto__"]);
    const many = addUses(none, Array.from({length: 300}, (_, i) => String.fromCodePoint(0x1f300 + i)));
    assert.ok(new TextEncoder().encode(JSON.stringify(writeUsage(many))).length < 8 * 1024);
});

test("the emoji of a message, each once and whole", () => {
    assert.deepEqual(emojiIn("Merci 😂😂 ❤️ 👍🏽 👩‍💻 🇫🇷 !"), ["😂", "❤️", "👍🏽", "👩‍💻", "🇫🇷"]);
    assert.deepEqual(emojiIn("10:30, #1 *, © 2026 ™"), []);
});
