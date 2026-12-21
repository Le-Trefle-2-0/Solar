import {test} from "node:test";
import assert from "node:assert/strict";
import {githubRepo, issueBody, labelsFor, parseIssueRef, versionOfMilestone} from "./github";

test("an issue is typed as a number, #number or its address", () => {
    assert.equal(parseIssueRef("341"), 341);
    assert.equal(parseIssueRef(" #341 "), 341);
    assert.equal(parseIssueRef("https://github.com/Le-Trefle-2-0/Solar/issues/341"), 341);
    assert.equal(parseIssueRef("https://github.com/Le-Trefle-2-0/Solar/issues/341#issuecomment-1"), 341);
    assert.equal(parseIssueRef("0"), null);
    assert.equal(parseIssueRef("abc"), null);
    assert.equal(parseIssueRef("https://github.com/Le-Trefle-2-0/Solar/pull/360"), null);
});

test("the version a milestone names", () => {
    assert.equal(versionOfMilestone("Release 1.1.0"), "1.1.0");
    assert.equal(versionOfMilestone("Beta 2.1"), null);
    assert.equal(versionOfMilestone(null), null);
});

test("the labels follow the report's type, and mark it as reported from Solar", () => {
    assert.deepEqual(labelsFor("BLOCKING", false), ["bug", "signalement"]);
    assert.deepEqual(labelsFor(null, false), ["bug", "signalement"]);
    assert.deepEqual(labelsFor("IMPROVEMENT", true), ["enhancement", "signalement", "roadmap"]);
});

test("the issue holds only the developer's text and where it comes from", () => {
    const body = issueBody("  Le bouton ne répond pas  ", "ck123");
    assert.ok(body.startsWith("Le bouton ne répond pas\n\n---\n"));
    assert.match(body, /signalement `ck123`/);
    assert.ok(issueBody("", "ck1").startsWith("---"));
});

test("the repository comes from GITHUB_REPO when it is owner/name", () => {
    const before = process.env.GITHUB_REPO;
    try {
        delete process.env.GITHUB_REPO;
        assert.equal(githubRepo(), "Le-Trefle-2-0/Solar");
        process.env.GITHUB_REPO = "someone/fork";
        assert.equal(githubRepo(), "someone/fork");
        process.env.GITHUB_REPO = "not a repo";
        assert.equal(githubRepo(), "Le-Trefle-2-0/Solar");
    } finally {
        if (before === undefined) delete process.env.GITHUB_REPO;
        else process.env.GITHUB_REPO = before;
    }
});
