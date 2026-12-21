import {test} from "node:test";
import assert from "node:assert/strict";
import {bar, buildTimeline, mondays, months, position, type ProjectTask, projectVersions, taskOf, taskStatus} from "./project-roadmap";

const task = (number: number, over: Partial<ProjectTask> = {}): ProjectTask => ({
    number, title: `Tâche ${number}`, url: `https://github.com/o/r/issues/${number}`, closed: false, status: "todo",
    start: null, end: null, milestone: "Release 1.1.0", milestoneDue: "2027-02-15T00:00:00Z", parent: null, ...over,
});

test("the project's status, in the members' words", () => {
    assert.equal(taskStatus("Done", false), "done");
    assert.equal(taskStatus("Todo", true), "done");
    assert.equal(taskStatus("Active Production", false), "active");
    assert.equal(taskStatus("Long Term Production", false), "long");
    assert.equal(taskStatus("Urgent", false), "urgent");
    assert.equal(taskStatus(undefined, false), "todo");
});

test("an item of the project: an issue with its dates, status, milestone and feature; drafts left out", () => {
    const t = taskOf({
        content: {__typename: "Issue", number: 14, title: "Stats", url: "u", state: "CLOSED", milestone: {title: "Release 1.1.0", dueOn: "2027-02-15T00:00:00Z"}, parent: {number: 9, title: "Parent", url: "p"}},
        fieldValues: {nodes: [{name: "Done", field: {name: "Status"}}, {date: "2027-01-04", field: {name: "Start date"}}, {date: "2027-01-29", field: {name: "Target date"}}, {}]},
    })!;
    assert.deepEqual([t.status, t.start, t.end, t.closed, t.parent?.number], ["done", "2027-01-04", "2027-01-29", true, 9]);
    assert.equal(taskOf({content: {__typename: "DraftIssue", title: "x"}, fieldValues: {nodes: []}}), null);
    assert.equal(taskOf({content: null, fieldValues: {nodes: []}}), null);
});

test("the versions still to come, nearest first", () => {
    const tasks = [task(1, {milestone: "Release 1.2.0"}), task(2), task(3, {milestone: "Release 1.0.3"}), task(4, {milestone: null}), task(5, {milestone: "Beta 2.1"})];
    assert.deepEqual(projectVersions(tasks, "1.0.8").map(v => v.version), ["1.1.0", "1.2.0"]);
    assert.deepEqual(projectVersions(tasks, null).map(v => v.version), ["1.0.3", "1.1.0", "1.2.0"]);
});

test("a version's tasks under their feature, the feature heading its group, those without a feature last", () => {
    const tasks = [
        task(291, {title: "Bot Discord", start: "2027-01-10", end: "2027-02-10"}),
        task(301, {parent: {number: 291, title: "Bot Discord", url: "b"}, start: "2027-01-20", end: "2027-01-25", status: "done", closed: true}),
        task(305, {parent: {number: 291, title: "Bot Discord", url: "b"}, start: "2027-01-12", end: "2027-01-18"}),
        task(23, {start: "2026-12-30", end: "2027-01-15", status: "long"}),
        task(40),
        task(999, {milestone: "Release 1.2.0", start: "2027-03-01", end: "2027-03-10"}),
    ];
    const t = buildTimeline(tasks, "1.1.0", "2027-01-15")!;
    assert.equal(t.milestone, "Release 1.1.0");
    assert.equal(t.due, "2027-02-15");
    assert.deepEqual(t.groups.map(g => g.feature?.number ?? null), [291, null]);
    assert.deepEqual(t.groups[0].tasks.map(x => x.number), [305, 301]);
    assert.deepEqual([t.groups[0].start, t.groups[0].end, t.groups[0].done], ["2027-01-10", "2027-02-10", 1]);
    assert.deepEqual(t.groups[1].tasks.map(x => x.number), [23, 40]);
    assert.deepEqual([t.total, t.done], [4, 1]);
    // From a few days before the first start to a few after the last date (the due date here)
    assert.equal(t.from, "2026-12-27");
    assert.equal(t.to, "2027-02-19");
    assert.equal(buildTimeline(tasks, "9.9.9", "2027-01-15"), null);
    // Today, a few days before the first date: the timeline starts from it
    assert.equal(buildTimeline(tasks, "1.1.0", "2026-12-21")!.from, "2026-12-18");
    // Months away: not stretched for it
    assert.equal(buildTimeline(tasks, "1.1.0", "2026-06-01")!.from, "2026-12-27");
});

test("positions on the timeline, bars, months and weeks", () => {
    const span = {from: "2027-01-01", to: "2027-01-10"};
    assert.equal(position(span, "2027-01-01"), 0);
    assert.equal(position(span, "2027-01-06"), 50);
    assert.equal(position(span, "2026-12-01"), 0);
    assert.deepEqual(bar(span, "2027-01-01", "2027-01-05"), {left: 0, width: 50});
    assert.deepEqual(bar(span, "2027-01-03", null), {left: 20, width: 10});
    assert.equal(bar(span, null, null), null);
    assert.deepEqual(months({from: "2026-12-28", to: "2027-01-10"}).map(m => m.label), ["janvier 2027"]);
    assert.deepEqual(months({from: "2026-12-10", to: "2027-01-10"}).map(m => m.label), ["décembre 2026", "janvier 2027"]);
    assert.deepEqual(mondays(span).map(m => m.day), [4]);
});
