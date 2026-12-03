import {test} from "node:test";
import assert from "node:assert/strict";
import {channelMentionIds, channelMentionsToText, channelQuery, messageLinkChannelIds, parseMessageLink, withChannelTokens} from "./channel-mentions";

test("picked channels become tokens, longest name first, and read back as names", () => {
    const picked = new Map([["Chat", "x"], ["Chat bénévoles", "benevoles"]]);
    const stored = withChannelTokens("Voir #Chat bénévoles et #Chat, mais pas #bénévolat", picked);
    assert.equal(stored, "Voir <#benevoles> et <#x>, mais pas #bénévolat");
    assert.deepEqual(channelMentionIds(stored + " <#x>"), ["benevoles", "x"]);
    // Known names; any other channel stays anonymous outside Solar (an écoute's number never leaks)
    assert.equal(channelMentionsToText(stored), "Voir #Chat bénévoles et #salon, mais pas #bénévolat");
    assert.equal(channelMentionsToText("<#ticket-42>", new Map([["ticket-42", "Écoute 00042"]])), "#Écoute 00042");
});

test("a # starting a word asks for suggestions, not one inside a word", () => {
    assert.equal(channelQuery("va voir #"), "");
    assert.equal(channelQuery("va voir #disc"), "disc");
    assert.equal(channelQuery("#be"), "be");
    assert.equal(channelQuery("C#"), null);
    assert.equal(channelQuery("va voir #disc ussion"), null);
});

test("a message link of this site is recognised, not another site's", () => {
    assert.deepEqual(parseMessageLink("https://letrefle.org/app/m/benevoles/42", "letrefle.org"),
        {channelId: "benevoles", messageId: 42, path: "/app/m/benevoles/42"});
    assert.equal(parseMessageLink("https://ailleurs.org/app/m/benevoles/42", "letrefle.org"), null);
    assert.equal(parseMessageLink("https://letrefle.org/app/be", "letrefle.org"), null);
    assert.deepEqual(messageLinkChannelIds("vu https://letrefle.org/app/m/1/7 et http://localhost:3000/app/m/dm-a-b/9"), ["1", "dm-a-b"]);
});
