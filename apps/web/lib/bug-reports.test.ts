import test from "node:test";
import assert from "node:assert/strict";
import {
    BUG_KINDS, BUG_URGENCIES, bugPriority, bugReportOrder, bugReportsHref, bugReportWhere, cleanBugReport,
    DESCRIPTION_MIN, MAX_SCREENSHOTS, parseBugReportFilters,
} from "./bug-reports";
import {describe, MAX_ENTRIES} from "./client-log";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const base = {kind: "ANNOYING", urgency: "MEDIUM"} as const;
const ok = (input: Parameters<typeof cleanBugReport>[0]) => {
    const result = cleanBugReport(input);
    assert.ok(result.ok, "error" in result ? result.error : "");
    return result.report;
};

test("a report needs a few words, and keeps them trimmed", () => {
    assert.equal(cleanBugReport({...base, description: "  bug ", screenshots: []}).ok, false);
    assert.equal(ok({...base, description: `  ${"x".repeat(DESCRIPTION_MIN)}  `, screenshots: []}).description, "x".repeat(DESCRIPTION_MIN));
});

test("screenshots: stored file ids only, never too many nor twice", () => {
    assert.equal(cleanBugReport({...base, description: "ça ne marche pas", screenshots: ["../etc/passwd"]}).ok, false);
    assert.equal(cleanBugReport({...base, description: "ça ne marche pas", screenshots: [id(1), id(1)]}).ok, false);
    assert.equal(cleanBugReport({...base, description: "ça ne marche pas", screenshots: Array.from({length: MAX_SCREENSHOTS + 1}, (_, i) => id(i))}).ok, false);
    assert.deepEqual(ok({...base, description: "ça ne marche pas", screenshots: [id(1), id(2)]}).screenshots, [id(1), id(2)]);
});

test("the page is a path of the site; the context only short strings", () => {
    assert.equal(ok({...base, description: "ça ne marche pas", screenshots: [], page: "https://evil.example/x"}).page, null);
    assert.equal(ok({...base, description: "ça ne marche pas", screenshots: [], page: "//evil.example"}).page, null);
    assert.equal(ok({...base, description: "ça ne marche pas", screenshots: [], page: "/app/planning"}).page, "/app/planning");
    const context = ok({...base, description: "ça ne marche pas", screenshots: [], context: {theme: "clair", bad: 3 as unknown as string, long: "y".repeat(500)}}).context;
    assert.deepEqual(Object.keys(context), ["theme", "long"]);
    assert.equal(context.long.length, 300);
});

test("logs: only well-formed lines, the latest kept", () => {
    const line = (n: number) => ({at: new Date(n * 1000).toISOString(), level: "log" as const, message: `ligne ${n}`});
    const logs = ok({
        ...base, description: "ça ne marche pas", screenshots: [],
        logs: [{at: "pas une date", level: "log", message: "x"}, {at: line(0).at, level: "rm -rf" as "log", message: "x"}, ...Array.from({length: MAX_ENTRIES + 5}, (_, i) => line(i))],
    }).logs!;
    assert.equal(logs.length, MAX_ENTRIES);
    assert.equal(logs.at(-1)!.message, `ligne ${MAX_ENTRIES + 4}`);
    assert.equal(ok({...base, description: "ça ne marche pas", screenshots: [], logs: null}).logs, null);
});

test("console values become text: errors with their stack, cycles survive", () => {
    const cycle: Record<string, unknown> = {a: 1};
    cycle.self = cycle;
    assert.match(describe(cycle), /circulaire/);
    assert.match(describe(new Error("boom")), /boom/);
    assert.equal(describe(undefined), "undefined");
});

test("type and urgency: required, and only the known ones", () => {
    const description = "ça ne marche pas";
    const without = cleanBugReport({description, screenshots: []} as unknown as Parameters<typeof cleanBugReport>[0]);
    assert.equal(without.ok, false);
    assert.match("error" in without ? without.error : "", /type/);
    assert.equal(cleanBugReport({kind: "BLOCKING", urgency: "SOON" as "HIGH", description, screenshots: []}).ok, false);
    assert.equal(cleanBugReport({kind: "CRASH" as "BLOCKING", urgency: "HIGH", description, screenshots: []}).ok, false);
    const report = ok({kind: "BLOCKING", urgency: "HIGH", description, screenshots: []});
    assert.equal(report.kind, "BLOCKING");
    assert.equal(report.urgency, "HIGH");
});

test("priority: urgent and blocking first, then by urgency, then by type", () => {
    assert.equal(bugPriority("BLOCKING", "HIGH"), 33);
    assert.equal(bugPriority("IMPROVEMENT", "LOW"), 11);
    const all = BUG_URGENCIES.flatMap(u => BUG_KINDS.map(k => [k, u] as const));
    const sorted = [...all].sort((a, b) => bugPriority(b[0], b[1]) - bugPriority(a[0], a[1]));
    assert.deepEqual(sorted[0], ["BLOCKING", "HIGH"]);
    assert.ok(bugPriority("IMPROVEMENT", "HIGH") > bugPriority("BLOCKING", "MEDIUM"));
    assert.ok(bugPriority("BLOCKING", "MEDIUM") > bugPriority("ANNOYING", "MEDIUM"));
    // The reports sent before the question: the middle, the column's default (prisma/schema.prisma)
    assert.equal(bugPriority(null, null), 22);
    assert.equal(bugPriority(undefined, "HIGH"), 32);
});

test("admin filters: read from the address, unknown values ignored", () => {
    assert.deepEqual(parseBugReportFilters({}), {status: "open", kind: "all", urgency: "all", sort: "priority"});
    assert.deepEqual(parseBugReportFilters({status: "PLANNED", kind: "none", urgency: ["HIGH", "LOW"], sort: "recent"}),
        {status: "PLANNED", kind: "none", urgency: "HIGH", sort: "recent"});
    assert.deepEqual(parseBugReportFilters({status: "DROP TABLE", kind: "x", urgency: "", sort: "y"}),
        {status: "open", kind: "all", urgency: "all", sort: "priority"});
});

test("admin filters: the Prisma query and the address", () => {
    const open = parseBugReportFilters({});
    assert.deepEqual(bugReportWhere(open), {status: {in: ["NEW", "IN_PROGRESS", "PLANNED"]}});
    assert.deepEqual(bugReportWhere({status: "all", kind: "none", urgency: "HIGH", sort: "priority"}), {kind: null, urgency: "HIGH"});
    assert.deepEqual(bugReportOrder(open), [{priority: "desc"}, {createdAt: "desc"}]);
    assert.deepEqual(bugReportOrder({...open, sort: "recent"}), [{createdAt: "desc"}]);
    assert.equal(bugReportsHref(open), "/app/admin/bugs");
    assert.equal(bugReportsHref({...open, status: "RESOLVED", kind: "BLOCKING"}, 2), "/app/admin/bugs?status=RESOLVED&kind=BLOCKING&page=2");
});

test("the member reads where their report is, with the version it is planned for or fixed in", async () => {
    const {memberBugStatus} = await import("./bug-reports");
    const {compareVersions} = await import("./versions");
    const status = (status: "NEW" | "IN_PROGRESS" | "PLANNED" | "DEFERRED" | "RESOLVED", githubMilestone: string | null = null, fixedIn: string | null = null, current: string | null = "1.0.8") =>
        memberBugStatus({status, githubMilestone, fixedIn}, current, compareVersions).label;
    assert.equal(status("NEW"), "Reçu");
    assert.equal(status("PLANNED"), "Validé");
    assert.equal(status("PLANNED", "Release 1.1.0"), "Prévu pour la 1.1.0");
    assert.equal(status("IN_PROGRESS", "Release 1.1.0"), "En cours");
    assert.equal(status("DEFERRED"), "Pas retenu pour l'instant");
    assert.equal(status("RESOLVED"), "Corrigé");
    assert.equal(status("RESOLVED", "Release 1.1.0", "1.1.0"), "Corrigé, arrive avec la 1.1.0");
    assert.equal(status("RESOLVED", "Release 1.1.0", "1.1.0", "1.1.0"), "Corrigé dans la 1.1.0");
    assert.equal(status("RESOLVED", "Release 1.1.0", "1.1.0", null), "Corrigé dans la 1.1.0");
});

test("versions compare number by number", async () => {
    const {compareVersions, isVersion} = await import("./versions");
    assert.ok(compareVersions("1.10.0", "1.9.9") > 0);
    assert.ok(compareVersions("1.0.8", "1.1.0") < 0);
    assert.equal(compareVersions("1.1.0", "1.1.0"), 0);
    assert.equal(isVersion("1.1.0"), true);
    assert.equal(isVersion("v1.1.0"), false);
});
