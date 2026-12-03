import {test} from "node:test";
import assert from "node:assert/strict";
import {completeEmoticon, completeShortcode, replaceEmoticons, replaceShortcodes, searchShortcodes, shortcodeQuery} from "./emoji-shortcodes";
import codes from "./emoji-shortcodes.json";

test("the dictionary has Discord's usual names", () => {
    assert.equal(codes["wink"], "😉");
    assert.equal(codes["joy"], "😂");
    assert.equal(codes["+1"], "👍");
    assert.equal(codes["thumbsup"], "👍");
    assert.equal(codes["100"], "💯");
    assert.equal(codes["heart"], "❤️");
});

test("a closing colon turns a known name into its emoji", () => {
    assert.equal(completeShortcode("salut :wink:", codes), "salut 😉");
    assert.equal(completeShortcode(":Joy:", codes), "😂");
    // Unknown, or not a shortcode
    assert.equal(completeShortcode("salut :pasunemoji:", codes), null);
    assert.equal(completeShortcode("rendez-vous à 10:30:", codes), null);
    assert.equal(completeShortcode("https://exemple.org:", codes), null);
});

test("the name being typed is suggested from two characters", () => {
    assert.equal(shortcodeQuery("salut :wi"), "wi");
    assert.equal(shortcodeQuery("salut :w"), null);
    assert.equal(shortcodeQuery("à 10:30"), null);
    assert.equal(shortcodeQuery("salut :)"), null);
    const found = searchShortcodes("wink", codes);
    assert.equal(found[0].emoji, "😉");
    // One line per emoji, at most the limit
    assert.equal(new Set(found.map(f => f.emoji)).size, found.length);
    assert.ok(searchShortcodes("sm", codes, 5).length <= 5);
});

test("what is left when sending is converted, nothing else", () => {
    assert.equal(replaceShortcodes(":wave: ça va ? :joy: :pasunemoji:", codes), "👋 ça va ? 😂 :pasunemoji:");
    assert.equal(replaceShortcodes("à 10:30:45, voir https://a.org:8080/x", codes), "à 10:30:45, voir https://a.org:8080/x");
    assert.equal(replaceShortcodes("bravo :clap:!", codes), "bravo 👏!");
});

test("a text smiley becomes its emoji once the space after it is typed", () => {
    assert.equal(completeEmoticon("salut ;) "), "salut 😉 ");
    assert.equal(completeEmoticon(":) "), "🙂 ");
    assert.equal(completeEmoticon("bof :-( "), "bof 🙁 ");
    assert.equal(completeEmoticon("grr >:( "), "grr 😠 ");
    assert.equal(completeEmoticon("je t'aime <3 "), "je t'aime ❤️ ");
    // Not yet (no space typed), inside a word, an address, a list, a time
    assert.equal(completeEmoticon("salut ;)"), null);
    assert.equal(completeEmoticon("voir http://site.org "), null);
    assert.equal(completeEmoticon("dossier C:/Users "), null);
    assert.equal(completeEmoticon("point 8) "), null);
    assert.equal(completeEmoticon("abc:) "), null);
});

test("smileys left in a message are converted when sending", () => {
    assert.equal(replaceEmoticons("ok :)"), "ok 🙂");
    assert.equal(replaceEmoticons(":D trop bien, xD!"), "😃 trop bien, 😆!");
    assert.equal(replaceEmoticons("voir https://exemple.org/:p et (a) :("), "voir https://exemple.org/:p et (a) 🙁");
    assert.equal(replaceEmoticons("rdv à 10:30"), "rdv à 10:30");
});
