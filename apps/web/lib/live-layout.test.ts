import {test} from "node:test";
import assert from "node:assert/strict";
import {
    addTile, applyPreset, chatWidthIn, columnsFor, defaultScreen, emptyLayout, moveBefore, moveBy, moveTo, optionOf, parseLayout, removeTile,
    presetOf, PRESETS, screenFor, screenLayout, SCREENS, tileSpan, updateTile, widget, withScreen,
} from "./live-layout";

test("layout: empty until arranged, anything broken ignored", () => {
    for (const v of [null, "{oops", "42", "[]", JSON.stringify({v: 2, screens: 3})]) assert.deepEqual(parseLayout(v), emptyLayout());
    // Nothing arranged: the default board on every screen
    assert.deepEqual(screenLayout(emptyLayout(), "wide"), defaultScreen());
    assert.deepEqual(defaultScreen().tiles.map(t => t.id), ["stats", "alerts", "waiting", "watch", "free", "transmissions", "expected", "today"]);
    // « En écoute » stays in the gallery: « Écoutes en parallèle » takes its place
    assert.ok(!defaultScreen().tiles.some(t => t.id === "listening"));
});

test("layout: tiles kept as saved, unknown widgets, sizes and options dropped, no widget twice", () => {
    const saved = parseLayout(JSON.stringify({v: 2, screens: {
        wide: {tiles: [
            {id: "notes", size: "xl"}, {id: "nope", size: "s"}, {id: "listening", size: "xl", collapsed: true, options: {sort: "name", previews: "maybe", x: "y"}},
            {id: "notes", size: "s"},
        ], chat: {hidden: true, width: 512.4}},
        huge: {tiles: []},
    }}));
    assert.deepEqual(Object.keys(saved.screens), ["wide"]);
    assert.deepEqual(saved.screens.wide, {
        tiles: [{id: "notes", size: "m"}, {id: "listening", size: "xl", collapsed: true, options: {sort: "name"}}],
        chat: {hidden: true, width: 512},
    });
});

test("layout: the first layout (order, hidden, spans) becomes tiles, under the counters", () => {
    const saved = parseLayout(JSON.stringify({order: ["today", "waiting"], hidden: ["expected"], spans: {waiting: 3, free: 2, listening: 1}, chat: {width: 400}}));
    const screen = saved.screens.standard!;
    assert.deepEqual(screen.tiles.map(t => [t.id, t.size]), [
        ["stats", "band"], ["today", "s"], ["waiting", "xl"], ["listening", "l"], ["free", "m"], ["transmissions", "t"],
    ]);
    assert.deepEqual(screen.chat, {hidden: false, width: 400});
    // Used for the other screens until they are arranged
    assert.equal(screenLayout(saved, "wide"), screen);
});

test("layout: one per kind of screen, the nearest arranged one otherwise", () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6].map(screenFor), ["compact", "compact", "standard", "standard", "wide", "wide"]);
    const compact = {...defaultScreen(), tiles: [{id: "waiting" as const, size: "m" as const}]};
    const wide = {...defaultScreen(), tiles: [{id: "notes" as const, size: "s" as const}]};
    let layout = withScreen(emptyLayout(), "compact", compact);
    assert.equal(screenLayout(layout, "wide"), compact);
    layout = withScreen(layout, "wide", wide);
    assert.equal(screenLayout(layout, "wide"), wide);
    assert.equal(screenLayout(layout, "compact"), compact);
    // Between the two: the larger one
    assert.equal(screenLayout(layout, "standard"), wide);
});

test("grid: columns from the room, tiles never wider than the grid, folded on one row", () => {
    assert.equal(columnsFor(1100), 3);
    assert.equal(columnsFor(5000), 6);
    assert.equal(columnsFor(100), 1);
    assert.deepEqual(tileSpan({id: "listening", size: "xl"}, 2), {columns: 2, rows: 4});
    assert.deepEqual(tileSpan({id: "stats", size: "band"}, 4), {columns: "all", rows: 1});
    assert.deepEqual(tileSpan({id: "free", size: "t", collapsed: true}, 4), {columns: 1, rows: 1});
});

test("editing: drag onto another tile, move, remove, add first, resize, options", () => {
    let s = defaultScreen();
    s = moveTo(s, "today", "stats");
    assert.deepEqual(s.tiles.slice(0, 2).map(t => t.id), ["today", "stats"]);
    // Forward: it takes the target's place, the target moving back one
    s = moveTo(s, "today", "watch");
    assert.deepEqual(s.tiles.slice(0, 5).map(t => t.id), ["stats", "alerts", "waiting", "watch", "today"]);
    s = moveTo(s, "today", "stats");
    assert.equal(moveBy(s, "today", -1), s);
    s = moveBy(s, "today", 1);
    assert.deepEqual(s.tiles.slice(0, 2).map(t => t.id), ["stats", "today"]);
    s = removeTile(s, "alerts");
    assert.ok(!s.tiles.some(t => t.id === "alerts"));
    s = addTile(s, "notes", "t");
    assert.deepEqual(s.tiles[0], {id: "notes", size: "t"});
    assert.equal(addTile(s, "notes"), s);
    // A size the widget doesn't come in: its default
    assert.deepEqual(addTile(removeTile(s, "notes"), "notes", "xl").tiles[0], {id: "notes", size: "m"});
    assert.equal(optionOf(s, "watch", "columns"), "auto");
    s = updateTile(s, "watch", {options: {columns: "3"}, collapsed: true});
    assert.equal(optionOf(s, "watch", "columns"), "3");
    assert.equal(optionOf(s, "watch", "show"), "started");
});

test("dragging: before a tile, last, or nothing when already there", () => {
    const s = defaultScreen();
    const ids = (x: typeof s) => x.tiles.map(t => t.id).join(",");
    assert.equal(ids(moveBefore(s, "today", "stats")), "today,stats,alerts,waiting,watch,free,transmissions,expected");
    assert.equal(ids(moveBefore(s, "stats", null)), "alerts,waiting,watch,free,transmissions,expected,today,stats");
    assert.equal(ids(moveBefore(s, "stats", "waiting")), "alerts,stats,waiting,watch,free,transmissions,expected,today");
    // Already before it, or before itself: the same layout (nothing to save, nothing to draw)
    assert.equal(moveBefore(s, "stats", "alerts"), s);
    assert.equal(moveBefore(s, "stats", "stats"), s);
    assert.equal(moveBefore(s, "today", null), s);
});

test("chat: a width within the room left", () => {
    assert.equal(chatWidthIn(null, 2000), 416);
    assert.equal(chatWidthIn(100, 2000), 300);
    assert.equal(chatWidthIn(1900, 2000), 1640);
});

test("presets: valid widgets and sizes, each screen offered one, the chat kept", () => {
    for (const p of PRESETS) {
        const ids = p.tiles.map(t => t.id);
        assert.equal(new Set(ids).size, ids.length, p.id);
        for (const t of p.tiles) assert.ok((widget(t.id).sizes as readonly string[]).includes(t.size), `${p.id}: ${t.id} ${t.size}`);
        // Saved and read back the same
        assert.deepEqual(parseLayout(JSON.stringify(withScreen(emptyLayout(), "wide", applyPreset(defaultScreen(), p.id)))).screens.wide!.tiles, p.tiles);
    }
    for (const s of SCREENS) assert.ok(PRESETS.some(p => (p.screens as readonly string[]).includes(s)), s);
    const mine = {...defaultScreen(), chat: {hidden: true, width: 500}};
    const busy = applyPreset(mine, "busy");
    assert.deepEqual(busy.chat, mine.chat);
    assert.equal(presetOf(busy), "busy");
    assert.equal(presetOf(defaultScreen()), "default");
    assert.equal(presetOf(updateTile(busy, "waiting", {size: "l"})), null);
});
