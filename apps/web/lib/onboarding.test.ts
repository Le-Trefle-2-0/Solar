import {test} from "node:test";
import assert from "node:assert/strict";
import {tourSteps} from "./onboarding";

const titles = (needsTwoFactor = false) => tourSteps(needsTwoFactor).map(s => s.title);

test("the tour covers the volunteer's essentials, never the administration menus", () => {
    const steps = tourSteps(false);
    assert.equal(steps[0].title, "Bienvenue sur Solar");
    assert.equal(titles().includes("Activez la double authentification"), false);
    assert.doesNotMatch(steps.map(s => s.text).join(" "), /Configuration|Bénévoles,|Statistiques|Rôles/);
});

test("an account whose access is suspended is told to enable 2FA", () => {
    assert.equal(titles(true).at(-1), "Activez la double authentification");
});
