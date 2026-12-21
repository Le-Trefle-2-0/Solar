import {test} from "node:test";
import assert from "node:assert/strict";
import {changelogVersions, parseChangelog, readChangelog, unseenVersions} from "./changelog";

test("a version's text loses its title; the template is not shown", () => {
    const c = parseChangelog("1.1.0", "# Solar 1.1.0\r\n\r\nUne phrase.\r\n\r\n## Nouveautés\r\n\r\n- **A** : b\r\n");
    assert.equal(c?.version, "1.1.0");
    assert.ok(c?.markdown.startsWith("Une phrase."));
    assert.ok(!c?.markdown.includes("# Solar"));
    assert.equal(parseChangelog("1.1.0", "# Solar 1.1.0\n\n<!-- À ÉCRIRE : … -->\n\n- x\n"), null);
    assert.equal(parseChangelog("1.1.0", "# Solar 1.1.0\n"), null);
});

test("the versions not seen yet: after the one seen, up to the one in service, newest first", () => {
    const all = ["1.0.8", "1.1.0", "1.1.1", "1.2.0", "1.10.0"];
    assert.deepEqual(unseenVersions(all, "1.0.8", "1.1.1"), ["1.1.1", "1.1.0"]);
    assert.deepEqual(unseenVersions(all, "1.1.1", "1.1.1"), []);
    assert.deepEqual(unseenVersions(all, "1.2.0", "1.10.0"), ["1.10.0"]);
});

test("the project's own changelog is found and every file is readable", () => {
    const versions = changelogVersions();
    assert.ok(versions.includes("1.1.0"));
    for (const v of versions) assert.ok(readChangelog(v), `changelog/${v}.md`);
    assert.equal(readChangelog("../package"), null);
});
