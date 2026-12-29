import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {join} from "node:path";
import {test} from "node:test";
import {constructMetadata} from "@/lib/metadata";
import {discordCard, DISCORD_CARD_MAX_BYTES, type DiscordCard} from "@/lib/share/discord-card";
import {SHARE_PAGES, solarShareKey} from "@/lib/share/pages";
import {productCard, recruitmentCard} from "@/lib/share/previews";
import {escapeDiscord, plainText, shorten} from "@/lib/share/text";

/** Discord's limits: it says nothing when one is passed, and shows another preview */
function assertFits(card: DiscordCard) {
    const payload = discordCard(card);
    assert.ok(Buffer.byteLength(JSON.stringify(payload)) <= DISCORD_CARD_MAX_BYTES, `${card.title}: too large`);
    assert.ok((card.buttons?.length ?? 0) <= 5);
    for (const b of card.buttons ?? []) {
        assert.ok(b.label.length <= 80);
        assert.ok(new URL(b.href, "https://letrefle.org").href.length <= 512);
    }
    for (const c of payload.component.components) if ("content" in c) assert.ok(c.content);
}

test("every page's card fits what Discord accepts", () => {
    for (const [key, page] of Object.entries(SHARE_PAGES)) {
        assertFits({...page, image: {url: `/apercu/image/${key}.png`, alt: page.headline}});
        assert.ok(page.description.length <= 200, `${key}: description too long`);
        if (page.logo) assert.ok(existsSync(join(process.cwd(), "public", page.logo)), page.logo);
    }
});

test("a long recruitment or product still fits", () => {
    const long = "**Écoute** [ici](https://x.fr) é_à * ".repeat(400);
    assertFits(recruitmentCard({id: "c".repeat(30), title: "É_".repeat(95), description: long, shortDescription: null, enabled: true, updatedAt: new Date(0)}));
    assertFits(productCard({slug: "a".repeat(100), name: "É*".repeat(95), description: long, images: [{fileId: "f".repeat(60), alt: "é".repeat(300)}], variants: [{priceCents: 1500, available: 0}, {priceCents: 2000, available: null}]}));
});

test("a link into Solar names its page, never what is in it", () => {
    assert.equal(solarShareKey("/app"), "solar");
    assert.equal(solarShareKey("/app/planning"), "solar-planning");
    assert.equal(solarShareKey("/app/admin/stats"), "solar-statistiques");
    assert.equal(solarShareKey("/app/be"), "solar-be");
    // Not /app/be, which starts the same
    assert.equal(solarShareKey("/app/benevoles"), "solar-benevoles");
    assert.equal(solarShareKey("/app/unknown"), "solar");
    const key = solarShareKey("/app/ticket/secret-id");
    assert.equal(key, "solar-ecoute");
    assert.ok(!JSON.stringify([SHARE_PAGES[key], constructMetadata({brand: "solar", share: key})]).includes("secret-id"));
    // Personal links: no button leads to them, no card repeats them
    for (const k of ["candidature", "vocal"]) assert.equal(SHARE_PAGES[k].buttons, undefined);
});

test("the page points to its picture and to its Discord card", () => {
    const m = constructMetadata({title: "FAQ", share: "faq"});
    assert.match(JSON.stringify(m.openGraph), /\/apercu\/image\/faq\.png/);
    assert.match(JSON.stringify(m.icons), /"discord:component-embed".*\/apercu\/carte\/faq\.json/);
    // A page without its own preview borrows the site's picture, not its buttons
    assert.ok(!JSON.stringify(constructMetadata({title: "Page introuvable"}).icons).includes("discord:component-embed"));
});

test("texts from the database are made plain, cut at a word and shown as written", () => {
    assert.equal(plainText("## Écoute\n\n- **Aider** les [autres](https://x.fr)\n- <b>vite</b>"), "Aider les autres vite");
    assert.equal(shorten("Une petite action pour vous", 20), "Une petite action…");
    assert.equal(shorten("Court", 20), "Court");
    assert.equal(escapeDiscord("@everyone <@1> [x](y)"), "\\@everyone \\<\\@1\\> \\[x\\]\\(y\\)");
});
