import {test} from "node:test";
import assert from "node:assert/strict";
import {betterAuth} from "better-auth";
import {memoryAdapter} from "better-auth/adapters/memory";
import {twoFactor} from "better-auth/plugins";
import {createOTP} from "@better-auth/utils/otp";
import {base32} from "@better-auth/utils/base32";
import {passwordlessTwoFactor} from "./passwordlessTwoFactor";

/*
 * An account's first steps, on Better Auth as Solar configures it: invited without a password
 * (app/actions/users.ts), its first one chosen from the invitation's link, then two-factor
 * authentication turned on. What the screens rely on.
 */

const SITE = "http://localhost:3000";
type Row = Record<string, unknown>;
const db: Record<string, Row[]> = {user: [], session: [], account: [], verification: [], twoFactor: []};
const resetLinks = new Map<string, string>();

const auth = betterAuth({
    baseURL: SITE,
    secret: "a-test-secret-that-is-long-enough-0123456789",
    database: memoryAdapter(db),
    emailAndPassword: {
        enabled: true,
        revokeSessionsOnPasswordReset: true,
        async sendResetPassword({user, token}) {
            resetLinks.set(user.email, token);
        },
    },
    // As lib/auth.ts
    plugins: [twoFactor({allowPasswordless: true}), passwordlessTwoFactor()],
    rateLimit: {enabled: false},
    logger: {disabled: true},
});

function absorb(jar: Map<string, string>, res: Response) {
    for (const line of res.headers.getSetCookie()) {
        const [pair, ...attrs] = line.split(";");
        const i = pair.indexOf("=");
        const name = pair.slice(0, i).trim(), value = pair.slice(i + 1).trim();
        if (attrs.some(a => /^\s*max-age=0\s*$/i.test(a)) || value === "") jar.delete(name); else jar.set(name, value);
    }
}

async function call(jar: Map<string, string>, path: string, body?: unknown) {
    const res = await auth.handler(new Request(`${SITE}/api/auth${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), origin: SITE, ...(body === undefined ? {} : {"content-type": "application/json"})},
        body: body === undefined ? undefined : JSON.stringify(body),
    }));
    absorb(jar, res);
    return res;
}

/** As inviteAction: the user alone, no credential account */
function invite(email: string) {
    const now = new Date();
    db.user.push({id: `u-${email}`, email, name: email, emailVerified: false, createdAt: now, updatedAt: now});
}

const totpOf = async (uri: string) =>
    createOTP(new TextDecoder().decode(base32.decode(new URL(uri).searchParams.get("secret")!))).totp();

test("Invited without a password: no password sign-in, two-factor refused, until one is chosen from the link", async () => {
    invite("nouveau@test.fr");
    const jar = new Map<string, string>();

    // Nothing to sign in with yet
    const noPassword = await call(jar, "/sign-in/email", {email: "nouveau@test.fr", password: "whatever-123"});
    assert.equal(noPassword.status, 401);

    // The invitation's link (a reset link): Better Auth creates the password
    await call(jar, "/request-password-reset", {email: "nouveau@test.fr", redirectTo: "/auth/reset-password"});
    const token = resetLinks.get("nouveau@test.fr");
    assert.ok(token, "the link is sent although the account has no password");
    assert.equal((await call(jar, "/reset-password", {newPassword: "mon-mot-de-passe", token})).status, 200);
    assert.ok(db.account.some(a => a.userId === "u-nouveau@test.fr" && a.providerId === "credential"));

    const signedIn = await call(jar, "/sign-in/email", {email: "nouveau@test.fr", password: "mon-mot-de-passe"});
    assert.equal(signedIn.status, 200);

    // Two-factor authentication: the backup codes come with the secret, at once
    const enabled = await call(jar, "/two-factor/enable", {password: "mon-mot-de-passe", issuer: "Solar"});
    assert.equal(enabled.status, 200);
    const {totpURI, backupCodes} = await enabled.json() as { totpURI: string; backupCodes: string[] };
    assert.equal(backupCodes.length, 10);
    // A wrong code, then the right one: on (no other call needed)
    assert.equal((await call(jar, "/two-factor/verify-totp", {code: "000000"})).status, 401);
    assert.equal((await call(jar, "/two-factor/verify-totp", {code: await totpOf(totpURI)})).status, 200);
    assert.equal(db.user.find(u => u.id === "u-nouveau@test.fr")!.twoFactorEnabled, true);

    // A backup code shown at activation opens a session later
    const other = new Map<string, string>();
    const again = await call(other, "/sign-in/email", {email: "nouveau@test.fr", password: "mon-mot-de-passe"});
    assert.equal((await again.json() as { twoFactorRedirect?: boolean }).twoFactorRedirect, true);
    assert.equal((await call(other, "/two-factor/verify-backup-code", {code: backupCodes[0]})).status, 200);
});

/** A session as a Discord sign-in opens it, `age` ms ago */
async function discordSession(userId: string, age = 0) {
    const ctx = await auth.$context;
    const session = await ctx.internalAdapter.createSession(userId);
    const row = db.session.find(s => s.token === session.token)!;
    row.createdAt = new Date(Date.now() - age);
    return new Map([["better-auth.session_token", await signed(session.token)]]);
}

test("Discord only, no password: two-factor turned on with a recent sign-in, off with a current code", async () => {
    invite("discord@test.fr");

    // An old session (a stolen one, say) cannot put its own authenticator on the account
    const old = await discordSession("u-discord@test.fr", 60 * 60 * 1000);
    const stale = await call(old, "/two-factor/enable", {issuer: "Solar"});
    assert.equal(stale.status, 403);
    assert.equal((await stale.json() as { code: string }).code, "SESSION_NOT_FRESH");

    // Just signed in with Discord: no password asked
    const jar = await discordSession("u-discord@test.fr");
    const enabled = await call(jar, "/two-factor/enable", {issuer: "Solar"});
    assert.equal(enabled.status, 200);
    const {totpURI, backupCodes} = await enabled.json() as { totpURI: string; backupCodes: string[] };
    assert.equal(backupCodes.length, 10);
    assert.equal((await call(jar, "/two-factor/verify-totp", {code: await totpOf(totpURI)})).status, 200);
    assert.equal(db.user.find(u => u.id === "u-discord@test.fr")!.twoFactorEnabled, true);

    // A session alone can neither remove the second factor, nor copy it, nor make new backup codes
    for (const path of ["/two-factor/disable", "/two-factor/get-totp-uri", "/two-factor/generate-backup-codes"]) {
        const refused = await call(jar, path, {});
        assert.equal(refused.status, 400, path);
        assert.equal((await refused.json() as { code: string }).code, "TWO_FACTOR_CODE_REQUIRED", path);
        assert.equal((await call(jar, path, {code: "000000"})).status, 401, path);
    }
    assert.equal(db.user.find(u => u.id === "u-discord@test.fr")!.twoFactorEnabled, true);

    // With the code of the moment: off
    const off = await call(jar, "/two-factor/disable", {code: await totpOf(totpURI)});
    assert.equal(off.status, 200);
    assert.equal(db.user.find(u => u.id === "u-discord@test.fr")!.twoFactorEnabled, false);
});

test("With a password, it is still the password that is asked for", async () => {
    invite("motdepasse@test.fr");
    const jar = await discordSession("u-motdepasse@test.fr");
    await auth.api.setPassword({body: {newPassword: "choisi-par-moi"}, headers: new Headers({cookie: `better-auth.session_token=${jar.get("better-auth.session_token")}`})});
    const refused = await call(jar, "/two-factor/enable", {});
    assert.equal(refused.status, 400);
    assert.equal((await refused.json() as { code: string }).code, "INVALID_PASSWORD");
    assert.equal((await call(jar, "/two-factor/enable", {password: "choisi-par-moi"})).status, 200);
});

/** A session token signed as Better Auth's cookie */
async function signed(token: string): Promise<string> {
    const {makeSignature} = await import("better-auth/crypto");
    return encodeURIComponent(`${token}.${await makeSignature(token, "a-test-secret-that-is-long-enough-0123456789")}`);
}
