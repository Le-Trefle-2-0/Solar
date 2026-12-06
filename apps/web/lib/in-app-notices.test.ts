import {test} from "node:test";
import assert from "node:assert/strict";
import {addNotice, channelLabel, channelPath, dropOpened, inAppNotice, MAX_NOTICES} from "./in-app-notices";

const at = (pathname: string | null, extra: Partial<{visible: boolean; doNotDisturb: boolean}> = {}) =>
    ({pathname, visible: true, doNotDisturb: false, now: 1000, ...extra});
const from = {id: "u1", name: "Juliette", image: "https://example.org/j.png"};

test("each channel's page and name", () => {
    assert.equal(channelPath("1"), "/app/be");
    assert.equal(channelPath("benevoles"), "/app/benevoles");
    assert.equal(channelPath("dm-a-b"), "/app/messages/dm-a-b");
    assert.equal(channelPath("perm-42"), "/app/chat");
    assert.equal(channelLabel("mention", "1"), "Discussion BE libre");
    assert.equal(channelLabel("mention", "perm-42"), "Chat Permanence");
    assert.equal(channelLabel("direct", "dm-a-b"), "Message privé");
});

test("a mention or a direct message: who, where, the message's start", () => {
    const notice = inAppNotice("mention", {channelId: "1", from, preview: "@Paul tu peux regarder ?"}, at("/app/ticket/abc"));
    assert.deepEqual(notice, {
        id: "mention:1", kind: "mention", channelId: "1", authorName: "Juliette", authorImage: "https://example.org/j.png",
        preview: "@Paul tu peux regarder ?", path: "/app/be", count: 1, at: 1000,
    });
    assert.equal(inAppNotice("direct", {channelId: "dm-a-b", from: null}, at("/app"))?.authorName, "Un membre");
});

test("never for the conversation in front of the member", () => {
    assert.equal(inAppNotice("mention", {channelId: "1", from}, at("/app/be")), null);
    assert.equal(inAppNotice("mention", {channelId: "perm-42", from}, at("/app/chat")), null);
    assert.equal(inAppNotice("direct", {channelId: "dm-a-b", from}, at("/app/messages/dm-a-b")), null);
    // The tab behind another one: the card waits for the member
    assert.ok(inAppNotice("mention", {channelId: "1", from}, at("/app/be", {visible: false})));
    // Another channel than the one open: shown
    assert.ok(inAppNotice("mention", {channelId: "benevoles", from}, at("/app/be")));
});

test("nothing in Ne pas déranger, without a channel, nor for a mention inside a direct conversation", () => {
    assert.equal(inAppNotice("mention", {channelId: "1", from}, at("/app", {doNotDisturb: true})), null);
    assert.equal(inAppNotice("direct", {channelId: "dm-a-b", from}, at("/app", {doNotDisturb: true})), null);
    assert.equal(inAppNotice("mention", {from}, at("/app")), null);
    assert.equal(inAppNotice("mention", {channelId: "dm-a-b", from}, at("/app")), null);
});

test("one card per conversation, the newest first, three at most", () => {
    const make = (channelId: string, preview: string) => inAppNotice("mention", {channelId, from, preview}, at("/app"))!;
    let list = addNotice([], make("1", "un"));
    list = addNotice(list, make("1", "deux"));
    assert.equal(list.length, 1);
    assert.equal(list[0].count, 2);
    assert.equal(list[0].preview, "deux");
    for (const id of ["benevoles", "perm-1", "perm-2"]) list = addNotice(list, make(id, id));
    assert.equal(list.length, MAX_NOTICES);
    assert.deepEqual(list.map(n => n.channelId), ["perm-2", "perm-1", "benevoles"]);
    // Opening that conversation takes its card away
    assert.deepEqual(dropOpened(list, "/app/benevoles").map(n => n.channelId), ["perm-2", "perm-1"]);
});
