import {test} from "node:test";
import assert from "node:assert/strict";
import {DEMO_PATH, tourSteps} from "./onboarding";

const ids = (needsTwoFactor = false) => tourSteps(needsTwoFactor).map(s => s.id);

test("the tour covers the volunteer's essentials, never the administration menus", () => {
    const steps = tourSteps(false);
    assert.equal(steps[0].title, "Bienvenue sur Solar");
    assert.equal(steps.at(-1)!.id, "end");
    assert.equal(ids().includes("two-factor"), false);
    assert.doesNotMatch(steps.map(s => s.text).join(" "), /Configuration|Statistiques|Rôles|Administration/);
    assert.equal(new Set(ids()).size, steps.length, "ids are unique");
});

test("an account whose access is suspended is told to enable 2FA, just before the end", () => {
    const steps = tourSteps(true);
    assert.equal(steps.at(-2)!.id, "two-factor");
    assert.equal(steps.at(-2)!.link?.href, "/app/settings?section=security");
});

test("the volunteer is made to act: the demonstration is opened, answered, closed and handed over", () => {
    const steps = tourSteps(false);
    const step = (id: string) => steps.find(s => s.id === id)!;
    assert.equal(step("planning-link").action, "click");
    assert.equal(step("demo-link").action, "click");
    assert.deepEqual(step("demo-answer").action, {event: "demo-sent"});
    assert.deepEqual(step("demo-transmission-form").action, {event: "demo-transmitted"});
    // Every step on the demonstration page says so, and keeps the demonstration in the menu
    for (const s of steps.filter(s => s.path === DEMO_PATH)) assert.ok(s.demo, s.id);
    // A step to click or fill in has something to click or fill in
    for (const s of steps.filter(s => s.action !== "next")) assert.ok(s.target?.length, s.id);
});
