import {test} from "node:test";
import assert from "node:assert/strict";
import {byVersion, isAhead, roadmapItem, roadmapVersion} from "./roadmap";
import type {GithubIssue, GithubMilestone} from "./github";

const issue = (number: number, labels: string[], state: "open" | "closed" = "open", extra: Partial<GithubIssue> = {}): GithubIssue => ({
    number, title: `Issue ${number}`, state, html_url: `https://github.com/o/r/issues/${number}`,
    labels: labels.map(name => ({name})), milestone: null, closed_at: null, ...extra,
});

const milestone: GithubMilestone = {
    number: 9, title: "Release 1.1.0", description: "  La bascule des écoutes.  ", state: "open",
    open_issues: 3, closed_issues: 1, due_on: "2027-02-15T08:00:00Z", html_url: "https://github.com/o/r/milestone/9",
};

test("only what is meant for the members is listed: roadmap and reports", () => {
    assert.equal(roadmapItem(issue(1, ["dependencies"])), null);
    assert.equal(roadmapItem(issue(2, [])), null);
    assert.equal(roadmapItem(issue(3, ["roadmap"], "open", {pull_request: {}})), null);
    assert.deepEqual(roadmapItem(issue(4, ["enhancement", "roadmap"])), {
        number: 4, title: "Issue 4", done: false, kind: "feature", reported: false, url: "https://github.com/o/r/issues/4",
    });
    const reported = roadmapItem(issue(5, ["bug", "signalement"], "closed"))!;
    assert.equal(reported.kind, "fix");
    assert.equal(reported.reported, true);
    assert.equal(reported.done, true);
    assert.equal(roadmapItem(issue(6, ["roadmap"]))!.kind, "other");
});

test("a version: its number, its progress from every issue, what is left first", () => {
    const v = roadmapVersion(milestone, [
        issue(10, ["roadmap"], "closed"), issue(12, ["roadmap"]), issue(11, ["signalement", "bug"]), issue(13, ["dependencies"]),
    ]);
    assert.equal(v.version, "1.1.0");
    assert.equal(v.description, "La bascule des écoutes.");
    assert.equal(v.open + v.closed, 4);
    assert.deepEqual(v.items.map(i => i.number), [11, 12, 10]);
});

test("versions in order, the nearest first, the others after", () => {
    const list = [
        {version: null, title: "Plus tard"}, {version: "1.2.0", title: "Release 1.2.0"},
        {version: "1.10.0", title: "Release 1.10.0"}, {version: "1.1.0", title: "Release 1.1.0"},
    ].sort(byVersion);
    assert.deepEqual(list.map(v => v.title), ["Release 1.1.0", "Release 1.2.0", "Release 1.10.0", "Plus tard"]);
});

test("a milestone of a version already behind the one in service is left out", () => {
    assert.equal(isAhead({version: "1.0.3"}, "1.0.8"), false);
    assert.equal(isAhead({version: "1.0.8"}, "1.0.8"), true);
    assert.equal(isAhead({version: "1.1.0"}, "1.0.8"), true);
    assert.equal(isAhead({version: null}, "1.0.8"), true);
    assert.equal(isAhead({version: "1.0.3"}, null), true);
});
