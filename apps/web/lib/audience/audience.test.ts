import {test} from "node:test";
import assert from "node:assert/strict";
import {
    browserOf, campaignOf, currentChromeVersion, deviceOf, isBot, isServerTimezone, looksAutomated, isCountedPath, languageOf, normalisePath, osOf, referrerHost,
    regionOfTimezone, sourceOf,
} from "./classify";
import {CounterImportError, parseCounterCsv} from "./counter-import";
import {compareYears, visitsOfDay} from "./history";
import {hitSchema, recordHit, type AudienceStore, type VisitRow} from "./hit";
import {buildReport} from "./report";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IPAD = "Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const ANDROID_TABLET = "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const ANDROID_PHONE = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";
const WINDOWS_EDGE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 Edg/124.0";
const MAC_FIREFOX = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.4; rv:125.0) Gecko/20100101 Firefox/125.0";

test("only the public site is counted, never the volunteers' space, sign-in, calls or the API", () => {
    for (const p of ["/", "/don", "/benevoles/abc", "/boutique/t-shirt", "/faq"]) assert.ok(isCountedPath(p), p);
    for (const p of ["/app", "/app/admin", "/auth/sign-in", "/settings", "/vocal/x", "/api/pulse", "/_next/static/x", "/discord/activity", "/candidature/abc"]) assert.ok(!isCountedPath(p), p);
});

test("paths lose their query string, an order's number and token-like segments", () => {
    assert.equal(normalisePath("/don?amount=10#top"), "/don");
    assert.equal(normalisePath("/newsletters/confirm?token=abc123"), "/newsletters/confirm");
    assert.equal(normalisePath("/boutique/commande/cmx6uc6zi001zshqhpd259gv2"), "/boutique/commande/…");
    assert.equal(normalisePath("/x/AbCdEf0123456789AbCdEf0123"), "/x/…");
    assert.equal(normalisePath("/benevoles/ecoutant-du-soir"), "/benevoles/ecoutant-du-soir");
    assert.equal(normalisePath("/faq/"), "/faq");
    assert.equal(normalisePath("/app/admin"), null);
    assert.equal(normalisePath("/" + "a".repeat(400))?.length, 255);
});

test("the referrer keeps its host only, never ours", () => {
    assert.equal(referrerHost("https://www.google.fr/search?q=ecoute", ["letrefle.org"]), "google.fr");
    assert.equal(referrerHost("https://letrefle.org/faq", ["letrefle.org"]), null);
    assert.equal(referrerHost("https://www.letrefle.org/faq", ["letrefle.org"]), null);
    assert.equal(referrerHost("android-app://com.google.android.gm/", ["letrefle.org"]), "android-app:com.google.android.gm");
    assert.equal(referrerHost("", ["letrefle.org"]), null);
    assert.equal(referrerHost("not a url", ["letrefle.org"]), null);
});

test("campaign parameters are read, the click identifiers only for their presence", () => {
    assert.deepEqual(campaignOf("?utm_source=Instagram&utm_medium=social&utm_campaign=Recrutement&token=secret"),
        {source: "instagram", medium: "social", campaign: "recrutement", ads: false});
    assert.equal(campaignOf("?gclid=abc").ads, true);
    assert.equal(campaignOf("?fbclid=abc").ads, false);
});

test("sources: search engines, AI assistants, social networks, e-mail, ads, campaigns, sites, direct", () => {
    assert.equal(sourceOf("google.fr"), "search");
    assert.equal(sourceOf("duckduckgo.com"), "search");
    assert.equal(sourceOf("qwant.com"), "search");
    assert.equal(sourceOf("chatgpt.com"), "ai");
    assert.equal(sourceOf("perplexity.ai"), "ai");
    assert.equal(sourceOf("gemini.google.com"), "ai");
    assert.equal(sourceOf("l.instagram.com"), "social");
    assert.equal(sourceOf("t.co"), "social");
    assert.equal(sourceOf("discord.com"), "social");
    assert.equal(sourceOf("mail.google.com"), "email");
    assert.equal(sourceOf("android-app:com.google.android.gm"), "email");
    assert.equal(sourceOf(null, {ads: true}), "ads");
    assert.equal(sourceOf("google.fr", {medium: "cpc"}), "ads");
    assert.equal(sourceOf(null, {medium: "newsletter"}), "email");
    assert.equal(sourceOf(null, {source: "affiche", campaign: "salon"}), "campaign");
    assert.equal(sourceOf(null, {medium: "social"}), "social");
    assert.equal(sourceOf("filsantejeunes.com"), "site");
    assert.equal(sourceOf(null), "direct");
});

test("devices, browsers and systems from the user agent; robots left out", () => {
    assert.equal(deviceOf(IPHONE), "mobile");
    assert.equal(deviceOf(ANDROID_PHONE), "mobile");
    assert.equal(deviceOf(IPAD), "tablet");
    assert.equal(deviceOf(ANDROID_TABLET), "tablet");
    assert.equal(deviceOf(WINDOWS_EDGE), "desktop");
    assert.equal(browserOf(IPHONE), "Safari");
    assert.equal(browserOf(WINDOWS_EDGE), "Edge");
    assert.equal(browserOf(ANDROID_PHONE), "Chrome");
    assert.equal(browserOf(MAC_FIREFOX), "Firefox");
    assert.equal(osOf(IPHONE), "iOS");
    assert.equal(osOf(ANDROID_PHONE), "Android");
    assert.equal(osOf(WINDOWS_EDGE), "Windows");
    assert.equal(osOf(MAC_FIREFOX), "macOS");
    assert.ok(isBot("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"));
    assert.ok(isBot("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/124.0"));
    assert.ok(isBot(null));
    assert.ok(!isBot(IPHONE));
});

test("the country comes from the time zone, never from the IP address", () => {
    assert.equal(regionOfTimezone("Europe/Paris"), "FR");
    assert.equal(regionOfTimezone("Europe/Brussels"), "BE");
    assert.equal(regionOfTimezone("America/Montreal"), "CA");
    assert.equal(regionOfTimezone("Indian/Reunion"), "RE");
    assert.equal(regionOfTimezone("Europe/Vaduz"), "Europe");
    assert.equal(regionOfTimezone("not a zone; drop table"), null);
    assert.equal(regionOfTimezone(null), null);
    assert.equal(languageOf("fr-FR"), "fr");
    assert.equal(languageOf("en"), "en");
    assert.equal(languageOf("??"), null);
});

function memoryStore() {
    const visits = new Map<string, VisitRow & {pageCount: number}>();
    const pages: {visitId: string; position: number; path: string; at: Date; durationMs: number | null}[] = [];
    const store: AudienceStore = {
        findVisit: async id => visits.get(id) ?? null,
        createVisit: async (data, first) => {
            visits.set(data.id, {...data, pageCount: 1});
            pages.push({visitId: data.id, position: 1, path: first.path, at: first.at, durationMs: null});
        },
        addPage: async (visitId, page) => {
            if (pages.some(p => p.visitId === visitId && p.position === page.position)) return;
            pages.push({visitId, ...page, durationMs: null});
            const v = visits.get(visitId)!;
            v.lastAt = page.at;
            v.pageCount = Math.max(v.pageCount, page.position);
        },
        setDuration: async (visitId, position, ms) => {
            for (const p of pages) if (p.visitId === visitId && p.position === position) p.durationMs = ms;
        },
        async deleteVisit(visitId: string) {
            visits.delete(visitId);
            for (let i = pages.length - 1; i >= 0; i--) if (pages[i].visitId === visitId) pages.splice(i, 1);
        },
    };
    return {store, visits, pages};
}

const visitor = {userAgent: IPHONE, member: false, optedOut: false, acceptLanguage: "fr-FR,fr;q=0.9", fetchSite: "same-origin"};
const V = "0123456789abcdef0123456789abcdef";

test("a visit: its first page describes it, the next ones follow, the time on screen is capped", async () => {
    const {store, visits, pages} = memoryStore();
    const t0 = new Date("2026-12-08T10:00:00Z");
    const first = hitSchema.parse({k: "view", v: V, n: 1, p: "/", r: "google.fr", us: null, um: null, uc: null, ads: false, tz: "Europe/Paris", l: "fr-FR"});
    assert.equal(await recordHit(first, visitor, store, t0), "stored");
    assert.deepEqual({...visits.get(V), startedAt: undefined, lastAt: undefined}, {
        id: V, startedAt: undefined, lastAt: undefined, entryPath: "/", source: "search", referrerHost: "google.fr",
        utmSource: null, utmMedium: null, utmCampaign: null, device: "mobile", browser: "Safari", os: "iOS",
        region: "FR", language: "fr", pageCount: 1,
    });
    await recordHit(hitSchema.parse({k: "view", v: V, n: 2, p: "/don?amount=20"}), visitor, store, new Date(t0.getTime() + 60_000));
    await recordHit(hitSchema.parse({k: "leave", v: V, n: 1, ms: 45_000}), visitor, store);
    await recordHit(hitSchema.parse({k: "leave", v: V, n: 2, ms: 5 * 3600_000}), visitor, store);
    assert.deepEqual(pages.map(p => [p.position, p.path, p.durationMs]), [[1, "/", 45_000], [2, "/don", 30 * 60_000]]);
    assert.equal(visits.get(V)!.pageCount, 2);
});

test("robots, members, refusals, excluded pages and orphan pages are not stored", async () => {
    const {store, visits} = memoryStore();
    const first = hitSchema.parse({k: "view", v: V, n: 1, p: "/"});
    assert.equal(await recordHit(first, {...visitor, userAgent: "Googlebot/2.1"}, store), "ignored");
    assert.equal(await recordHit(first, {...visitor, member: true}, store), "ignored");
    assert.equal(await recordHit(first, {...visitor, optedOut: true}, store), "ignored");
    assert.equal(await recordHit(hitSchema.parse({k: "view", v: V, n: 1, p: "/app/admin"}), visitor, store), "ignored");
    assert.equal(await recordHit(hitSchema.parse({k: "view", v: V, n: 3, p: "/faq"}), visitor, store), "ignored");
    assert.equal(visits.size, 0);
});

test("a page of a visit over for hours is not added to it", async () => {
    const {store, pages} = memoryStore();
    const t0 = new Date("2026-12-08T10:00:00Z");
    await recordHit(hitSchema.parse({k: "view", v: V, n: 1, p: "/"}), visitor, store, t0);
    assert.equal(await recordHit(hitSchema.parse({k: "view", v: V, n: 2, p: "/faq"}), visitor, store, new Date(t0.getTime() + 3 * 3600_000)), "ignored");
    assert.equal(pages.length, 1);
});

test("hits outside the expected shape are refused", () => {
    assert.ok(!hitSchema.safeParse({k: "view", v: "short", n: 1, p: "/"}).success);
    assert.ok(!hitSchema.safeParse({k: "view", v: V, n: 0, p: "/"}).success);
    assert.ok(!hitSchema.safeParse({k: "view", v: V, n: 1, p: "/", ip: "1.2.3.4"}).success);
    assert.ok(!hitSchema.safeParse({k: "leave", v: V, n: 1, ms: -5}).success);
    assert.ok(!hitSchema.safeParse({k: "other", v: V}).success);
});

test("the report: totals, sources, pages, journeys and transitions", () => {
    const at = (h: number) => new Date(Date.UTC(2026, 11, 8, h));
    const base = {referrerHost: null, utmSource: null, utmMedium: null, utmCampaign: null, browser: "Safari", os: "iOS", region: "FR", language: "fr"};
    const visits = [
        {...base, id: "a", startedAt: at(9), pageCount: 3, entryPath: "/", source: "search", referrerHost: "google.fr", device: "mobile"},
        {...base, id: "b", startedAt: at(10), pageCount: 1, entryPath: "/", source: "direct", device: "desktop"},
        {...base, id: "c", startedAt: at(20), pageCount: 2, entryPath: "/benevoles", source: "social", referrerHost: "instagram.com", device: "mobile", utmSource: "instagram", utmCampaign: "recrutement"},
    ];
    const pages = [
        {visitId: "a", position: 1, path: "/", durationMs: 10_000},
        {visitId: "a", position: 2, path: "/don", durationMs: 30_000},
        {visitId: "a", position: 3, path: "/don/success", durationMs: null},
        {visitId: "b", position: 1, path: "/", durationMs: 4_000},
        {visitId: "c", position: 1, path: "/benevoles", durationMs: 20_000},
        {visitId: "c", position: 2, path: "/benevoles", durationMs: 2_000},
        // A page of a visit outside the period: left out
        {visitId: "z", position: 1, path: "/faq", durationMs: 1_000},
    ];
    const r = buildReport(visits, pages, {from: at(0), to: at(22)}, {visits: 2, pageViews: 3});
    assert.equal(r.totals.visits, 3);
    assert.equal(r.totals.pageViews, 6);
    assert.equal(r.totals.pagesPerVisit, 2);
    // b saw one page, c reloaded the same one: two visits of a single page
    assert.ok(Math.abs(r.totals.bounceRate - 2 / 3) < 1e-9);
    assert.equal(r.totals.avgVisitSeconds, (40 + 4 + 22) / 3);
    assert.deepEqual(r.previous, {visits: 2, pageViews: 3});
    assert.deepEqual(r.days, [{day: "2026-12-08", visits: 3, pageViews: 6, imported: 0}]);
    assert.equal(r.hours[10].visits, 1); // 9h UTC = 10h in Paris
    assert.deepEqual(r.sources.map(s => [s.source, s.count]).sort(), [["direct", 1], ["search", 1], ["social", 1]]);
    assert.deepEqual(r.referrers.map(x => x.host).sort(), ["google.fr", "instagram.com"]);
    assert.deepEqual(r.campaigns, [{source: "instagram", medium: null, campaign: "recrutement", count: 1}]);
    const home = r.pages.find(p => p.path === "/")!;
    assert.deepEqual(home, {path: "/", views: 2, visits: 2, entries: 2, exits: 1, avgSeconds: 7});
    assert.equal(r.pages.find(p => p.path === "/don/success")!.avgSeconds, null);
    assert.deepEqual(r.entryPages, [{key: "/", count: 2}, {key: "/benevoles", count: 1}]);
    const t = (from: string | null, to: string | null) => r.transitions.find(x => x.from === from && x.to === to)?.count ?? 0;
    assert.equal(t(null, "/"), 2);
    assert.equal(t("/", "/don"), 1);
    assert.equal(t("/", null), 1);
    assert.equal(t("/don/success", null), 1);
    assert.equal(t("/benevoles", "/benevoles"), 1);
    assert.deepEqual(r.journeys.find(j => j.pages[0] === "/benevoles")!.pages, ["/benevoles"]);
    assert.deepEqual(r.journeys.find(j => j.pages.length === 3)!.pages, ["/", "/don", "/don/success"]);
    assert.deepEqual(r.devices.map(d => [d.device, d.count]), [["mobile", 2], ["desktop", 1]]);
});

test("the flow chart follows the main pages and groups the marginal ones", async () => {
    const {buildFlowChart} = await import("./flows");
    const flow = {
        entry: "/", visits: 100, sequences: [
            {pages: ["/"], ended: true, count: 30},
            {pages: ["/", "/don"], ended: true, count: 20},
            {pages: ["/", "/don", "/don/success"], ended: true, count: 15},
            {pages: ["/", "/benevoles", "/benevoles/ecoute", "/"], ended: false, count: 25},
            // Marginal: 3 % of the visits
            {pages: ["/", "/legal", "/faq"], ended: true, count: 3},
            {pages: ["/", "/benevoles", "/partner/x"], ended: true, count: 2},
            {pages: ["/", "/faq"], ended: true, count: 5},
        ],
    };
    const chart = buildFlowChart(flow, 0.05);
    const n = (key: string) => chart.nodes.find(x => x.key === key);
    assert.equal(n("0:/")!.count, 100);
    assert.equal(n("1:end")!.count, 30);
    assert.equal(n("1:/don")!.count, 35);
    assert.equal(n("1:/benevoles")!.count, 27);
    assert.equal(n("1:/faq")!.count, 5);
    // Under 5 visits out of 100: grouped, and not followed further
    assert.equal(n("1:other")!.count, 3);
    assert.equal(n("1:/legal"), undefined);
    assert.equal(n("2:/faq"), undefined);
    assert.equal(n("2:other")!.count, 2);
    assert.equal(n("2:/don/success")!.count, 15);
    assert.equal(n("3:/")!.count, 25);
    // A visit that went on after its fourth page has no end node there
    assert.equal(n("4:end"), undefined);
    assert.equal(chart.hidden, 5);
    // Every visit that leaves a node arrives somewhere: the flows add up
    for (const node of chart.nodes) {
        const into = chart.links.filter(l => chart.nodes[l.target] === node).reduce((s, l) => s + l.value, 0);
        if (node.step > 0) assert.equal(into, node.count, node.key);
    }
    // Coloured by the page chosen after the first one, the biggest first
    assert.deepEqual(chart.branches, ["/don", "/benevoles", "/faq"]);
    assert.ok(chart.links.filter(l => chart.nodes[l.source].key === "1:/don").every(l => l.branch === "/don"));
});

test("two flows of the same size between the same pages stay apart", async () => {
    const {buildFlowChart} = await import("./flows");
    const chart = buildFlowChart({
        entry: "/", visits: 2, sequences: [
            {pages: ["/", "/don", "/"], ended: true, count: 1},
            {pages: ["/", "/boutique", "/"], ended: true, count: 1},
        ],
    });
    // Same source, target and value, only the colour differs: why the chart is drawn anew for each
    // set of data (flow-chart.tsx), Recharts giving both the same key
    const last = chart.links.filter(l => chart.nodes[l.target].key === "3:end");
    assert.equal(last.length, 2);
    assert.equal(new Set(last.map(l => `${l.source}-${l.target}-${l.value}`)).size, 1);
    assert.deepEqual(last.map(l => l.branch).sort(), ["/boutique", "/don"]);
});

test("the flow chart without the bounces", async () => {
    const {buildFlowChart, withoutBounces} = await import("./flows");
    const flow = withoutBounces({
        entry: "/", visits: 77, sequences: [
            {pages: ["/"], ended: true, count: 60},
            {pages: ["/", "/benevoles"], ended: true, count: 12},
            {pages: ["/", "/don"], ended: true, count: 5},
        ],
    });
    assert.equal(flow.visits, 17);
    const chart = buildFlowChart(flow, 0.05);
    assert.equal(chart.visits, 17);
    assert.equal(chart.nodes.find(n => n.key === "1:end"), undefined);
    assert.equal(chart.nodes.find(n => n.key === "2:end")!.count, 17);
    // Only bounces: nothing left to draw
    const none = withoutBounces({entry: "/faq", visits: 3, sequences: [{pages: ["/faq"], ended: true, count: 3}]});
    assert.deepEqual([none.visits, buildFlowChart(none).links.length], [0, 0]);
});

test("programs that pass for browsers are left out", async () => {
    const now = new Date("2026-12-08T10:00:00Z");
    const fresh = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${currentChromeVersion(now) - 2}.0.0.0 Safari/537.36`;
    const browser = {userAgent: fresh, acceptLanguage: "fr-FR", fetchSite: "same-origin"};
    assert.ok(!looksAutomated(browser, now));
    assert.ok(!looksAutomated({...browser, userAgent: IPHONE}, now));
    assert.ok(!looksAutomated({...browser, fetchSite: null}, now), "older browsers send no Sec-Fetch-Site");
    assert.ok(looksAutomated({...browser, acceptLanguage: null}, now));
    assert.ok(looksAutomated({...browser, fetchSite: "cross-site"}, now));
    assert.ok(looksAutomated({...browser, userAgent: fresh.replace(/Chrome\/\d+/, "Chrome/98")}, now));
    assert.ok(isServerTimezone("UTC") && isServerTimezone("Etc/GMT") && !isServerTimezone("Europe/Paris"));

    const {store, visits} = memoryStore();
    const first = hitSchema.parse({k: "view", v: V, n: 1, p: "/", tz: "UTC", l: "en-US"});
    assert.equal(await recordHit(first, visitor, store, now), "ignored");
    assert.equal(await recordHit(hitSchema.parse({k: "view", v: V, n: 1, p: "/", tz: "Europe/Paris"}), {...visitor, acceptLanguage: ""}, store, now), "ignored");
    assert.equal(visits.size, 0);
});

test("counter.dev's export: visits per day, totals by dimension, the rest left out", () => {
    const csv = [
        "dimension,type,count",
        "date,2024-05-12,14", "date,2024-05-13,0", "ref,www.google.com,3166", "page,/benevoles/poste/be/,1142",
        "country,fr,8753", "page,/a,b,2", "unknown,x,1", "date,2024-13-40,3", "ref,broken", "",
    ].join("\r\n");
    const parsed = parseCounterCsv(csv);
    assert.deepEqual([...parsed.days], [["2024-05-12", 14], ["2024-05-13", 0]]);
    assert.deepEqual(parsed.totals.map(t => [t.dimension, t.key, t.count]), [
        ["ref", "www.google.com", 3166], ["page", "/benevoles/poste/be/", 1142], ["country", "fr", 8753], ["page", "/a,b", 2],
    ]);
    assert.equal(parsed.skipped, 3);
    assert.throws(() => parseCounterCsv("day,visits\n2024-01-01,3"), CounterImportError);
    assert.throws(() => parseCounterCsv("dimension,type,count\nref,google.com,3"), CounterImportError);
});

test("counter.dev's days before ours, ours after: no day counts twice; three years of months", () => {
    const imported = new Map([["2024-12-30", 10], ["2025-01-15", 5], ["2026-11-30", 7], ["2026-12-01", 99]]);
    const own = new Map([["2026-12-01", 3], ["2026-12-02", 4]]);
    assert.deepEqual(visitsOfDay("2026-11-30", own, imported, "2026-12-01"), {visits: 7, imported: true});
    assert.deepEqual(visitsOfDay("2026-12-01", own, imported, "2026-12-01"), {visits: 3, imported: false});
    assert.equal(visitsOfDay("2026-10-01", own, imported, "2026-12-01"), null);

    const years = compareYears(own, imported, "2026-12-01", "2026-12-08");
    assert.deepEqual(years.years, [2024, 2025, 2026]);
    assert.deepEqual(years.months[11].visits, [10, null, 7]);
    assert.deepEqual(years.months[10].visits, [null, null, 7]);
    assert.deepEqual(years.months[0].visits, [null, 5, null]);
    assert.ok(years.imported);
});

test("a visit that ends with a sign-in to Solar is erased, only by a signed-in member", async () => {
    const {store, visits, pages} = memoryStore();
    const t0 = new Date("2026-12-08T10:00:00Z");
    await recordHit(hitSchema.parse({k: "view", v: V, n: 1, p: "/", tz: "Europe/Paris"}), visitor, store, t0);
    await recordHit(hitSchema.parse({k: "view", v: V, n: 2, p: "/benevoles"}), visitor, store, new Date(t0.getTime() + 30_000));
    const forget = hitSchema.parse({k: "forget", v: V});
    assert.equal(await recordHit(forget, visitor, store), "ignored", "not signed in: nothing erased");
    assert.equal(visits.size, 1);
    assert.equal(await recordHit(forget, {...visitor, member: true}, store), "erased");
    assert.equal(visits.size, 0);
    assert.equal(pages.length, 0);
});
