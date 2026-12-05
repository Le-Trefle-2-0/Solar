import {test} from "node:test";
import assert from "node:assert/strict";
import {
    availableUnits,
    type CatalogueVariant,
    checkoutPaid,
    DEFAULT_SHOP_CONFIG,
    formatPrice,
    helloAssoName,
    notificationIntentIds,
    parseShopConfig,
    priceCart,
    sameToken,
    shippingFor,
    slugify,
} from "./shop";

const variant = (id: string, priceCents: number, available: number | null, productActive = true): CatalogueVariant =>
    ({id, name: "", priceCents, productName: `Produit ${id}`, productActive, available});

test("prices come from the catalogue, never from the cart", () => {
    const catalogue = new Map([["a", variant("a", 1500, null)], ["b", variant("b", 800, 5)]]);
    const cart = priceCart([{variantId: "a", quantity: 2}, {variantId: "b", quantity: 1}], catalogue);
    assert.equal(cart.itemsCents, 3800);
    assert.deepEqual(cart.problems, []);
});

test("lines of the same article are merged, quantities bounded", () => {
    const catalogue = new Map([["a", variant("a", 100, null)]]);
    const cart = priceCart([{variantId: "a", quantity: 15}, {variantId: "a", quantity: 15}, {variantId: "a", quantity: 0}], catalogue);
    assert.equal(cart.lines.length, 1);
    assert.equal(cart.lines[0].quantity, 20);
});

test("articles out of stock, hidden or unknown are refused", () => {
    const catalogue = new Map([["a", variant("a", 100, 1)], ["h", variant("h", 100, null, false)]]);
    const cart = priceCart([{variantId: "a", quantity: 2}, {variantId: "h", quantity: 1}, {variantId: "x", quantity: 1}], catalogue);
    assert.equal(cart.lines.length, 0);
    assert.deepEqual(cart.problems.map(p => p.kind), ["stock", "unavailable", "unavailable"]);
    assert.deepEqual(priceCart([], catalogue).problems, [{kind: "empty"}]);
});

test("unpaid orders hold stock; uncounted stock stays unlimited", () => {
    assert.equal(availableUnits(5, 2), 3);
    assert.equal(availableUnits(1, 3), 0);
    assert.equal(availableUnits(null, 10), null);
});

test("postage: pickup is free, and shipping from the threshold", () => {
    const config = {...DEFAULT_SHOP_CONFIG, shippingCents: 500, freeShippingFromCents: 4000};
    assert.equal(shippingFor(config, "SHIPPING", 3999), 500);
    assert.equal(shippingFor(config, "SHIPPING", 4000), 0);
    assert.equal(shippingFor(config, "PICKUP", 100), 0);
    assert.equal(shippingFor({...config, freeShippingFromCents: null}, "SHIPPING", 1_000_000), 500);
});

test("a malformed configuration falls back to the defaults, closed", () => {
    assert.deepEqual(parseShopConfig("not json"), DEFAULT_SHOP_CONFIG);
    assert.equal(parseShopConfig(JSON.stringify({enabled: "yes", shippingCents: -3})).enabled, false);
    assert.equal(parseShopConfig(JSON.stringify({shippingCents: -3})).shippingCents, 500);
    assert.equal(parseShopConfig(JSON.stringify({freeShippingFromCents: 2500})).freeShippingFromCents, 2500);
});

test("a payment counts only when HelloAsso authorized the right amount", () => {
    const paid = {order: {id: 9, amount: {total: 2300}, payments: [{state: "Authorized", amount: 2300}]}};
    assert.deepEqual(checkoutPaid(paid, 2300), {paid: true, helloassoOrderId: 9});
    assert.deepEqual(checkoutPaid(paid, 2400), {paid: false});
    assert.deepEqual(checkoutPaid({order: {amount: {total: 2300}, payments: [{state: "Refused"}]}}, 2300), {paid: false});
    assert.deepEqual(checkoutPaid({id: 3}, 2300), {paid: false});
    assert.deepEqual(checkoutPaid(null, 2300), {paid: false});
    const preprod = {order: {amount: {total: 100}, payments: [{state: "AuthorizedPreprod"}]}};
    assert.equal(checkoutPaid(preprod, 100).paid, false);
    assert.equal(checkoutPaid(preprod, 100, true).paid, true);
});

test("notifications only point to orders to check", () => {
    const body = {eventType: "Order", data: {checkoutIntentId: 12, order: {checkoutIntentId: 13}}, metadata: {shopOrderId: "clxyz0123456789", x: "<script>"}};
    assert.deepEqual(notificationIntentIds(body), {intentIds: [12, 13], shopOrderIds: ["clxyz0123456789"], donationIds: []});
    assert.deepEqual(notificationIntentIds("nothing"), {intentIds: [], shopOrderIds: [], donationIds: []});
    assert.deepEqual(notificationIntentIds({metadata: {donationId: "cldon0123456789"}}).donationIds, ["cldon0123456789"]);
    assert.deepEqual(notificationIntentIds({metadata: {shopOrderId: "x' OR 1=1"}}).shopOrderIds, []);
});

test("formatting and addresses", () => {
    assert.equal(formatPrice(1500), "15 €");
    assert.equal(formatPrice(1250), "12,50 €");
    assert.equal(slugify("T-shirt Trèfle (bio) !"), "t-shirt-trefle-bio");
    assert.equal(slugify("!!!"), "article");
});

test("payer names HelloAsso would refuse are not prefilled", () => {
    assert.equal(helloAssoName("  Jean-Éric "), "Jean-Éric");
    assert.equal(helloAssoName("J"), null);
    assert.equal(helloAssoName("Test"), null);
    assert.equal(helloAssoName("Annna"), null);
    assert.equal(helloAssoName("R2D2"), null);
    assert.equal(helloAssoName("Brr"), null);
});

test("order secrets compare exactly", () => {
    assert.equal(sameToken("abc", "abc"), true);
    assert.equal(sameToken("abc", "abd"), false);
    assert.equal(sameToken("abc", "abcd"), false);
});

test("a promo code takes off at most what it applies to", async () => {
    const {discountFor} = await import("./shop");
    assert.equal(discountFor({kind: "AMOUNT", value: 500, includesShipping: false}, 1800, 500), 500);
    assert.equal(discountFor({kind: "AMOUNT", value: 5000, includesShipping: false}, 1800, 500), 1800);
    assert.equal(discountFor({kind: "AMOUNT", value: 5000, includesShipping: true}, 1800, 500), 2300);
    assert.equal(discountFor({kind: "PERCENT", value: 10, includesShipping: false}, 1800, 500), 180);
    assert.equal(discountFor({kind: "PERCENT", value: 10, includesShipping: true}, 1805, 500), 231);
    assert.equal(discountFor({kind: "PERCENT", value: 100, includesShipping: true}, 1800, 500), 2300);
});

test("a promo code is refused outside its dates, its uses or once disabled", async () => {
    const {promoProblem, normalizePromoCode, isPromoCode} = await import("./shop");
    const now = new Date("2026-12-10T12:00:00Z");
    const open = {active: true, startsAt: null, endsAt: null, maxUses: null};
    assert.equal(promoProblem(open, 1000, now), null);
    assert.match(promoProblem(null, 0, now)!, /n'existe pas/);
    assert.match(promoProblem({...open, active: false}, 0, now)!, /n'existe pas/);
    assert.match(promoProblem({...open, startsAt: new Date("2026-12-11T00:00:00Z")}, 0, now)!, /pas encore/);
    assert.match(promoProblem({...open, endsAt: new Date("2026-12-09T23:59:59Z")}, 0, now)!, /expiré/);
    assert.equal(promoProblem({...open, maxUses: 3}, 2, now), null);
    assert.match(promoProblem({...open, maxUses: 3}, 3, now)!, /autant de fois/);
    assert.equal(normalizePromoCode(" noel 25 "), "NOEL25");
    assert.equal(isPromoCode("NOEL-25"), true);
    assert.equal(isPromoCode("A"), false);
    assert.equal(isPromoCode("NOËL"), false);
});

test("promo dates are whole days in Paris, summer and winter", async () => {
    const {parisDay, parisDateString} = await import("./shop");
    assert.equal(parisDay("2026-12-24", false).toISOString(), "2026-12-23T23:00:00.000Z");
    assert.equal(parisDay("2026-12-24", true).toISOString(), "2026-12-24T22:59:59.999Z");
    assert.equal(parisDay("2026-07-01", false).toISOString(), "2026-06-30T22:00:00.000Z");
    assert.equal(parisDateString(parisDay("2026-07-01", true)), "2026-07-01");
    assert.equal(parisDateString(parisDay("2026-03-29", false)), "2026-03-29");
});
