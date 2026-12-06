import {test} from "node:test";
import assert from "node:assert/strict";
import {DEMO_PATH, tourLevel, tourSteps} from "./onboarding";

// The default roles' permissions (apps/api/src/lib/defaultRoles.ts)
const TRAINEE = ["tickets.spectate", "permanence.register", "permanence.unregister"];
const LISTENER = ["tickets.send_message", "tickets.close", "tickets.transmission", "tickets.launch_voice", "permanence.register", "permanence.unregister"];
const REFERENT = [...LISTENER, "tickets.attribute", "tickets.read_all", "permanence.open", "management.view_transmission"];
const SYSADMIN = [...LISTENER, "settings.manage", "management.view_stats", "system.debug"];

const ids = (permissions: string[], needsTwoFactor = false) => tourSteps({needsTwoFactor, permissions}).map(s => s.id);

test("the level follows the roles: in training, écoutant·e, référent·e", () => {
    assert.equal(tourLevel(TRAINEE), "training");
    assert.equal(tourLevel(LISTENER), "listener");
    assert.equal(tourLevel(REFERENT), "referent");
    assert.equal(tourLevel(["admin.sudo"]), "referent");
});

test("in training: short, the planning, the permanence and an écoute to watch", () => {
    const steps = ids(TRAINEE);
    assert.deepEqual(steps, ["welcome", "planning-link", "planning", "permanence", "demo-link", "demo-messages", "end"]);
    assert.ok(steps.length < ids(LISTENER).length);
});

test("an écoutant·e answers, closes and hands over the demonstration; no live board nor administration", () => {
    const steps = tourSteps({needsTwoFactor: false, permissions: LISTENER});
    const step = (id: string) => steps.find(s => s.id === id)!;
    assert.deepEqual(step("demo-answer").action, {event: "demo-sent"});
    assert.deepEqual(step("demo-transmission-form").action, {event: "demo-transmitted"});
    assert.equal(steps.some(s => s.id === "live" || s.id.startsWith("admin")), false);
    assert.doesNotMatch(steps.map(s => s.text).join(" "), /Statistiques|Rôles|Configuration/);
});

test("more access, a fuller tour: the live board for référent·es, the administration for its members", () => {
    assert.ok(ids(REFERENT).includes("live"));
    const sysadmin = tourSteps({needsTwoFactor: false, permissions: SYSADMIN});
    const menu = sysadmin.find(s => s.id === "admin-menu")!;
    assert.match(menu.text, /Statistiques/);
    assert.match(menu.text, /Journaux et diagnostic/);
    assert.match(menu.text, /Problèmes signalés/);
    assert.equal(menu.path, "/app/admin/stats");
    assert.ok(ids(["admin.sudo"]).length > ids(REFERENT).length);
});

test("2FA, when it is needed, just before the end, whatever the level", () => {
    for (const permissions of [TRAINEE, LISTENER, SYSADMIN]) {
        const steps = tourSteps({needsTwoFactor: true, permissions});
        assert.equal(steps.at(-2)!.id, "two-factor");
        assert.equal(steps.at(-2)!.link?.href, "/app/settings?section=security");
        assert.equal(ids(permissions).includes("two-factor"), false);
    }
});

test("every tour is well formed", () => {
    for (const permissions of [TRAINEE, LISTENER, REFERENT, SYSADMIN, ["admin.sudo"]]) {
        const steps = tourSteps({needsTwoFactor: false, permissions});
        assert.equal(steps[0].title, "Bienvenue sur Solar");
        assert.equal(steps.at(-1)!.id, "end");
        assert.equal(new Set(steps.map(s => s.id)).size, steps.length, "ids are unique");
        // Every step on the demonstration page keeps the demonstration in the menu
        for (const s of steps.filter(s => s.path === DEMO_PATH)) assert.ok(s.demo, s.id);
        // A step to click or fill in has something to click or fill in
        for (const s of steps.filter(s => s.action !== "next")) assert.ok(s.target?.length, s.id);
    }
});
