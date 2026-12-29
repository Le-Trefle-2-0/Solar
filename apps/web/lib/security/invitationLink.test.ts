import {test} from "node:test";
import assert from "node:assert/strict";
import {betterAuth} from "better-auth";
import {memoryAdapter} from "better-auth/adapters/memory";
import {createInvitationLink} from "./invitationLink";

/* The invitation's link on Better Auth itself: accepted days later, once, unlike a reset link. */

const SITE = "http://localhost:3000";
const DAY = 24 * 60 * 60 * 1000;
const db: Record<string, Record<string, unknown>[]> = {user: [], session: [], account: [], verification: []};
let resetUrl = "";

const auth = betterAuth({
    baseURL: SITE,
    secret: "a-test-secret-that-is-long-enough-0123456789",
    database: memoryAdapter(db),
    emailAndPassword: {
        enabled: true,
        async sendResetPassword({url}) {
            resetUrl = url;
        },
    },
    rateLimit: {enabled: false},
    logger: {disabled: true},
});

function invite(id: string) {
    const now = new Date();
    db.user.push({id, email: `${id}@test.fr`, name: id, emailVerified: false, createdAt: now, updatedAt: now});
}

/** Opens the e-mail's link: the query the reset page receives */
async function open(url: string) {
    const res = await auth.handler(new Request(url));
    const to = new URL(res.headers.get("location")!);
    assert.equal(to.origin + to.pathname, `${SITE}/auth/reset-password`);
    return to.searchParams;
}

const choose = (token: string) => auth.handler(new Request(`${SITE}/api/auth/reset-password`, {
    method: "POST",
    headers: {origin: SITE, "content-type": "application/json"},
    body: JSON.stringify({newPassword: "mon-mot-de-passe", token}),
}));

test("An invitation opened 13 days later still sets the first password, once", async (t) => {
    t.mock.timers.enable({apis: ["Date"], now: Date.now()});
    invite("tardif");
    const {url} = await createInvitationLink(await auth.$context, "tardif", `${SITE}/auth/reset-password`);
    t.mock.timers.tick(13 * DAY);
    const token = (await open(url)).get("token");
    assert.ok(token);
    assert.equal((await choose(token)).status, 200);
    assert.ok(db.account.some(a => a.userId === "tardif" && a.providerId === "credential"));
    assert.equal((await choose(token)).status, 400);
});

test("After 14 days, it is refused", async (t) => {
    t.mock.timers.enable({apis: ["Date"], now: Date.now()});
    invite("oublie");
    const {url} = await createInvitationLink(await auth.$context, "oublie", `${SITE}/auth/reset-password`);
    t.mock.timers.tick(14 * DAY + 1000);
    assert.equal((await open(url)).get("error"), "INVALID_TOKEN");
});

test("A « Mot de passe oublié » link still lasts an hour", async (t) => {
    t.mock.timers.enable({apis: ["Date"], now: Date.now()});
    invite("perdu");
    await auth.api.requestPasswordReset({body: {email: "perdu@test.fr", redirectTo: `${SITE}/auth/reset-password`}});
    t.mock.timers.tick(61 * 60 * 1000);
    assert.equal((await open(resetUrl)).get("error"), "INVALID_TOKEN");
});
