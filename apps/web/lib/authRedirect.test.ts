import {test} from "node:test";
import assert from "node:assert/strict";
import {safeDestination, twoFactorLocation} from "./authRedirect";
import {authErrorMessage, discordErrorMessage, isExpiredChallenge} from "./authErrors";
import {trustToken} from "./security/oauthTwoFactor";
import {createHMAC} from "@better-auth/utils/hmac";

const BASE = "https://letrefle.org/api/auth";

test("safeDestination: a page of this site only", () => {
    assert.equal(safeDestination("/app/ticket/12"), "/app/ticket/12");
    assert.equal(safeDestination("/app?x=1"), "/app?x=1");
    for (const bad of [null, "", "https://evil.example", "//evil.example", "/\\evil.example", "app", "/a\nb"]) {
        assert.equal(safeDestination(bad), "/app", String(bad));
    }
});

test("twoFactorLocation: website and desktop app, the sign-in page at the code step", () => {
    assert.equal(twoFactorLocation("/app", BASE), "https://letrefle.org/auth/sign-in?a2f=1");
    assert.equal(twoFactorLocation(null, BASE), "https://letrefle.org/auth/sign-in?a2f=1");
    assert.equal(twoFactorLocation("https://letrefle.org/app/live", BASE),
        "https://letrefle.org/auth/sign-in?a2f=1&callbackURL=%2Fapp%2Flive");
    // Never on to another site afterwards
    assert.equal(twoFactorLocation("https://evil.example/x", BASE), "https://letrefle.org/auth/sign-in?a2f=1");
});

test("twoFactorLocation: the mobile app's link, with a2f=1", () => {
    assert.equal(twoFactorLocation("solar:///", BASE), "solar:///?a2f=1");
    assert.equal(twoFactorLocation("solar://app?x=1", BASE), "solar://app?x=1&a2f=1");
});

test("trustToken: the two-factor plugin's own token, so a device it trusted is recognized", async () => {
    const expected = await createHMAC("SHA-256", "base64urlnopad").sign("secret", "user1!trust-device-abc");
    assert.equal(trustToken("secret", "user1", "trust-device-abc"), expected);
});

test("authErrorMessage: in French, the expired challenge told apart", () => {
    assert.match(authErrorMessage({code: "INVALID_EMAIL_OR_PASSWORD"}), /mot de passe incorrect/);
    assert.match(authErrorMessage({code: "INVALID_CODE"}), /Code incorrect/);
    assert.match(authErrorMessage({status: 429}), /Patientez/);
    assert.equal(authErrorMessage({code: "SOMETHING"}, "Autre."), "Autre.");
    assert.ok(isExpiredChallenge({code: "INVALID_TWO_FACTOR_COOKIE"}));
    assert.ok(isExpiredChallenge({code: "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE"}));
    assert.ok(!isExpiredChallenge({code: "INVALID_CODE"}));
});

test("discordErrorMessage: what went wrong with Discord, nothing when cancelled", () => {
    assert.equal(discordErrorMessage(null), null);
    assert.equal(discordErrorMessage("access_denied"), null);
    assert.match(discordErrorMessage("signup_disabled")!, /n'est associé à aucun compte Solar/);
    assert.match(discordErrorMessage("account_not_linked")!, /Paramètres › Connexion/);
    assert.match(discordErrorMessage("state_mismatch")!, /interrompue/);
    assert.match(discordErrorMessage("whatever")!, /n'a pas abouti/);
});
