import {after, before, test} from "node:test";
import assert from "node:assert/strict";
import {betterAuth} from "better-auth";
import {memoryAdapter} from "better-auth/adapters/memory";
import {twoFactor} from "better-auth/plugins";
import {createOTP} from "@better-auth/utils/otp";
import {base32} from "@better-auth/utils/base32";
import {expo} from "@better-auth/expo";
import {oauthTwoFactor} from "./oauthTwoFactor";

/*
 * The whole way, as in production (lib/auth.ts): « Discord » on the sign-in page, Discord's return,
 * then the code. Discord itself is played by a stub of fetch (its token and user endpoints).
 */

const SITE = "http://localhost:3000";
type Row = Record<string, unknown>;
const db: Record<string, Row[]> = {user: [], session: [], account: [], verification: [], twoFactor: []};

const auth = betterAuth({
    baseURL: SITE,
    secret: "a-test-secret-that-is-long-enough-0123456789",
    database: memoryAdapter(db),
    emailAndPassword: {enabled: true},
    account: {accountLinking: {enabled: true, allowDifferentEmails: true}},
    socialProviders: {discord: {clientId: "id", clientSecret: "secret", disableSignUp: true}},
    trustedOrigins: [SITE, "solar://"],
    // In lib/auth.ts's order: the code step first, then the Expo plugin adds the cookies to the app's link
    plugins: [twoFactor(), oauthTwoFactor(), expo()],
    rateLimit: {enabled: false},
    logger: {disabled: true},
});

const realFetch = globalThis.fetch;
/** The Discord account the stub answers with */
let discordId = "100000000000000001";
before(() => {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url.startsWith("https://discord.com/api/oauth2/token")) {
            return Response.json({access_token: "at", token_type: "Bearer", expires_in: 3600, scope: "identify email"});
        }
        if (decodeURIComponent(url).startsWith("https://discord.com/api/users/@me")) {
            return Response.json({id: discordId, username: discordId, global_name: discordId, email: `u${discordId}@discord.test`, verified: true, avatar: null, discriminator: "0"});
        }
        return realFetch(input, init);
    }) as typeof fetch;
});
after(() => {
    globalThis.fetch = realFetch;
});

/** A tiny cookie jar: name → value, expired ones dropped */
function absorb(jar: Map<string, string>, res: Response) {
    for (const line of res.headers.getSetCookie()) {
        const [pair, ...attrs] = line.split(";");
        const i = pair.indexOf("=");
        const name = pair.slice(0, i).trim(), value = pair.slice(i + 1).trim();
        const expired = attrs.some(a => /^\s*max-age=0\s*$/i.test(a)) || value === "";
        if (expired) jar.delete(name); else jar.set(name, value);
    }
}
const cookieHeader = (jar: Map<string, string>) => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");

async function call(jar: Map<string, string>, path: string, body?: unknown) {
    const res = await auth.handler(new Request(`${SITE}/api/auth${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {cookie: cookieHeader(jar), origin: SITE, ...(body === undefined ? {} : {"content-type": "application/json"})},
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "manual",
    }));
    absorb(jar, res);
    return res;
}

/** An account with a password, Discord linked; with two-factor authentication on if asked */
async function account(email: string, discord: string, withTwoFactor: boolean): Promise<string | null> {
    const jar = new Map<string, string>();
    const signUp = await call(jar, "/sign-up/email", {email, password: "password-1234", name: email});
    assert.equal(signUp.status, 200);
    const user = db.user.find(u => u.email === email)!;
    db.account.push({id: `acc-${discord}`, providerId: "discord", accountId: discord, userId: user.id, createdAt: new Date(), updatedAt: new Date()});
    if (!withTwoFactor) return null;
    const enabled = await call(jar, "/two-factor/enable", {password: "password-1234"});
    const {totpURI} = await enabled.json() as { totpURI: string };
    // The URI carries the secret in base32; the codes are made from the secret itself
    const secret = new TextDecoder().decode(base32.decode(new URL(totpURI).searchParams.get("secret")!));
    const verified = await call(jar, "/two-factor/verify-totp", {code: await createOTP(secret).totp()});
    assert.equal(verified.status, 200);
    assert.equal(db.user.find(u => u.email === email)!.twoFactorEnabled, true);
    return secret;
}

/** « Discord » on the sign-in page, then Discord's return; the response of that return */
async function viaDiscord(jar: Map<string, string>, discord: string, callbackURL = "/app/live") {
    discordId = discord;
    const start = await call(jar, "/sign-in/social", {provider: "discord", callbackURL, errorCallbackURL: "/auth/sign-in"});
    const {url} = await start.json() as { url: string };
    const state = new URL(url).searchParams.get("state")!;
    return call(jar, `/callback/discord?code=c0de&state=${encodeURIComponent(state)}`);
}

const sessionsOf = (email: string) => db.session.filter(s => s.userId === db.user.find(u => u.email === email)!.id);

test("Discord on an account with two-factor authentication: the code is asked for, then the session opens", async () => {
    const secret = (await account("a2f@test.fr", "100000000000000001", true))!;
    const before = sessionsOf("a2f@test.fr").length;
    const jar = new Map<string, string>();
    const back = await viaDiscord(jar, "100000000000000001");

    assert.equal(back.status, 302);
    assert.equal(back.headers.get("location"), `${SITE}/auth/sign-in?a2f=1&callbackURL=%2Fapp%2Flive`);
    assert.ok(![...jar.keys()].some(k => k.endsWith("session_token")), "no session before the code");
    assert.ok([...jar.keys()].some(k => k.endsWith("two_factor")), "the challenge's cookie");
    assert.equal(sessionsOf("a2f@test.fr").length, before, "the session Discord opened is gone");
    const noSession = await call(jar, "/get-session");
    assert.equal(await noSession.json(), null);

    // A wrong code, then the right one
    assert.equal((await call(jar, "/two-factor/verify-totp", {code: "000000"})).status, 401);
    const ok = await call(jar, "/two-factor/verify-totp", {code: await createOTP(secret).totp(), trustDevice: true});
    assert.equal(ok.status, 200);
    const session = await (await call(jar, "/get-session")).json() as { user: { email: string } };
    assert.equal(session.user.email, "a2f@test.fr");

    // This device is now trusted: Discord alone next time
    jar.delete([...jar.keys()].find(k => k.endsWith("session_token"))!);
    const again = await viaDiscord(jar, "100000000000000001");
    assert.equal(again.headers.get("location"), "/app/live");
    assert.ok([...jar.keys()].some(k => k.endsWith("session_token")));
});

test("Discord on an account without two-factor authentication: signed in at once", async () => {
    await account("simple@test.fr", "100000000000000002", false);
    const jar = new Map<string, string>();
    const back = await viaDiscord(jar, "100000000000000002");
    assert.equal(back.status, 302);
    assert.equal(back.headers.get("location"), "/app/live");
    assert.ok([...jar.keys()].some(k => k.endsWith("session_token")));
});

test("A Discord account linked to nobody: back to the sign-in page with the reason", async () => {
    const jar = new Map<string, string>();
    const back = await viaDiscord(jar, "100000000000000003");
    assert.equal(back.status, 302);
    const location = new URL(back.headers.get("location")!, SITE);
    assert.equal(location.pathname, "/auth/sign-in");
    assert.ok(location.searchParams.get("error"), "an error code for the page");
});

test("The mobile app: back to its link at the code step, the challenge's cookie with it", async () => {
    await account("mobile@test.fr", "100000000000000004", true);
    const jar = new Map<string, string>();
    const back = await viaDiscord(jar, "100000000000000004", "solar:///");
    const location = new URL(back.headers.get("location")!);
    assert.equal(location.protocol, "solar:");
    assert.equal(location.searchParams.get("a2f"), "1");
    const cookies = location.searchParams.get("cookie") ?? "";
    assert.match(cookies, /two_factor=/);
    assert.doesNotMatch(cookies.replace(/session_token=;[^,]*/g, ""), /session_token=[^;]/, "no live session in the link");
});
