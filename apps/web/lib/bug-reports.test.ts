import test from "node:test";
import assert from "node:assert/strict";
import {cleanBugReport, DESCRIPTION_MIN, MAX_SCREENSHOTS} from "./bug-reports";
import {describe, MAX_ENTRIES} from "./client-log";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ok = (input: Parameters<typeof cleanBugReport>[0]) => {
    const result = cleanBugReport(input);
    assert.ok(result.ok, "error" in result ? result.error : "");
    return result.report;
};

test("a report needs a few words, and keeps them trimmed", () => {
    assert.equal(cleanBugReport({description: "  bug ", screenshots: []}).ok, false);
    assert.equal(ok({description: `  ${"x".repeat(DESCRIPTION_MIN)}  `, screenshots: []}).description, "x".repeat(DESCRIPTION_MIN));
});

test("screenshots: stored file ids only, never too many nor twice", () => {
    assert.equal(cleanBugReport({description: "ça ne marche pas", screenshots: ["../etc/passwd"]}).ok, false);
    assert.equal(cleanBugReport({description: "ça ne marche pas", screenshots: [id(1), id(1)]}).ok, false);
    assert.equal(cleanBugReport({description: "ça ne marche pas", screenshots: Array.from({length: MAX_SCREENSHOTS + 1}, (_, i) => id(i))}).ok, false);
    assert.deepEqual(ok({description: "ça ne marche pas", screenshots: [id(1), id(2)]}).screenshots, [id(1), id(2)]);
});

test("the page is a path of the site; the context only short strings", () => {
    assert.equal(ok({description: "ça ne marche pas", screenshots: [], page: "https://evil.example/x"}).page, null);
    assert.equal(ok({description: "ça ne marche pas", screenshots: [], page: "//evil.example"}).page, null);
    assert.equal(ok({description: "ça ne marche pas", screenshots: [], page: "/app/planning"}).page, "/app/planning");
    const context = ok({description: "ça ne marche pas", screenshots: [], context: {theme: "clair", bad: 3 as unknown as string, long: "y".repeat(500)}}).context;
    assert.deepEqual(Object.keys(context), ["theme", "long"]);
    assert.equal(context.long.length, 300);
});

test("logs: only well-formed lines, the latest kept", () => {
    const line = (n: number) => ({at: new Date(n * 1000).toISOString(), level: "log" as const, message: `ligne ${n}`});
    const logs = ok({
        description: "ça ne marche pas", screenshots: [],
        logs: [{at: "pas une date", level: "log", message: "x"}, {at: line(0).at, level: "rm -rf" as "log", message: "x"}, ...Array.from({length: MAX_ENTRIES + 5}, (_, i) => line(i))],
    }).logs!;
    assert.equal(logs.length, MAX_ENTRIES);
    assert.equal(logs.at(-1)!.message, `ligne ${MAX_ENTRIES + 4}`);
    assert.equal(ok({description: "ça ne marche pas", screenshots: [], logs: null}).logs, null);
});

test("console values become text: errors with their stack, cycles survive", () => {
    const cycle: Record<string, unknown> = {a: 1};
    cycle.self = cycle;
    assert.match(describe(cycle), /circulaire/);
    assert.match(describe(new Error("boom")), /boom/);
    assert.equal(describe(undefined), "undefined");
});
