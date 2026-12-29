import {test} from "node:test";
import assert from "node:assert/strict";
import {duration, invitationAdvice, invitationState, INVITATION_STEPS, invitationStep, isUnknownPassword, type InvitationInfo} from "./invitations";

const HOUR = 60 * 60 * 1000, DAY = 24 * HOUR;
const now = Date.UTC(2026, 11, 27);
const sent = (more: Partial<InvitationInfo> = {}): InvitationInfo => ({
    sentAt: now - DAY, expiresAt: now + 13 * DAY, sentCount: 1,
    openedAt: null, reminderSentAt: null, expiredNoticeSentAt: null, sendError: null, delivery: "sent", ...more,
});
const state = (invitation: InvitationInfo | null, hasAccess = false) => invitationState({hasAccess, invitation}, now);

test("Where an invitation stands", () => {
    assert.equal(state(sent()), "pending");
    assert.equal(state(sent({expiresAt: now + DAY + 1})), "pending");
    assert.equal(state(sent({expiresAt: now + DAY})), "expiring");
    assert.equal(state(sent({expiresAt: now})), "expired");
    assert.equal(state(sent({sendError: "refused"})), "failed");
    // Expired says more than a failed e-mail
    assert.equal(state(sent({sendError: "refused", expiresAt: now - 1})), "expired");
    assert.equal(state(sent({expiresAt: now - DAY}), true), "ready");
    // The random password of older accounts is not one they chose
    assert.equal(state(null, true), "ready");
    assert.equal(state(null), "unknown");
});

test("The time left, in words", () => {
    assert.equal(duration(13 * DAY + 4 * HOUR + 59_000), "13 j 4 h");
    assert.equal(duration(2 * DAY), "2 j");
    assert.equal(duration(5 * HOUR + 20 * 60_000), "5 h 20 min");
    assert.equal(duration(10_000), "1 min");
});

test("The advice tells a link never opened from one opened and left", () => {
    const expired = {expiresAt: now - 1};
    assert.match(invitationAdvice({hasAccess: false, invitation: sent(expired)}, now), /jamais ouvert/);
    assert.match(invitationAdvice({hasAccess: false, invitation: sent({...expired, openedAt: now - DAY})}, now), /sans aller au bout/);
});

test("The step reached", () => {
    const step = (more: Partial<InvitationInfo>, hasAccess = false) => INVITATION_STEPS[invitationStep(hasAccess, sent(more))];
    assert.equal(step({delivery: "sending"}), "Envoi en cours");
    assert.equal(step({}), "Envoyé");
    assert.equal(step({delivery: "bounced"}), "Envoyé");
    assert.equal(step({delivery: "delivered"}), "Reçu");
    // Opened from an e-mail whose delivery is not confirmed yet
    assert.equal(step({openedAt: now}), "Lien ouvert");
    assert.equal(step({openedAt: now}, true), "Mot de passe choisi");
});

test("The random password of the first versions is not one they chose", () => {
    const created = new Date(now);
    const account = (providerId: string, later: number) => ({providerId, updatedAt: new Date(now + later)});
    assert.equal(isUnknownPassword(account("credential", 40), created), true);
    // Chosen from the e-mail, over the random one or not
    assert.equal(isUnknownPassword(account("credential", 60_000), created), false);
    assert.equal(isUnknownPassword(account("discord", 40), created), false);
});
