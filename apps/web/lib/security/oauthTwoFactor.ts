import {createHmac, timingSafeEqual} from "node:crypto";
import {createAuthMiddleware} from "better-auth/api";
import {deleteSessionCookie, expireCookie} from "better-auth/cookies";
import {generateRandomString} from "better-auth/crypto";
import {twoFactorLocation} from "../authRedirect";

/*
 * Discord sign-in, then the second factor (#251).
 *
 * Better Auth's two-factor plugin only asks for the code after a password. A Discord sign-in used
 * to be refused outright for an account with two-factor authentication, which left a raw JSON error
 * on screen (the desktop app, the website) and locked out anyone who only knew Discord. Now Discord
 * counts as the first factor, exactly like the password: the session it opened is dropped at once,
 * a two-factor challenge (the plugin's own cookie and records) takes its place, and the page asks
 * for the authenticator's code or a backup code, which opens the session (verify-totp,
 * verify-backup-code). A device trusted after an earlier code (« Se souvenir de cet appareil ») is
 * not asked again, as after a password.
 *
 * Same names and formats as better-auth/plugins/two-factor (1.7): TWO_FACTOR_COOKIE_NAME,
 * TRUST_DEVICE_COOKIE_NAME, the `2fa-` and `2fa-attempts-` verification records, the trust token.
 */

const TWO_FACTOR_COOKIE = "two_factor";
const TRUST_DEVICE_COOKIE = "trust_device";
/** The plugin's defaults: ten minutes to type the code, a trusted device for 30 days */
const CHALLENGE_MAX_AGE = 600;
const TRUST_DEVICE_MAX_AGE = 30 * 24 * 60 * 60;

/** The trust token the two-factor plugin writes: HMAC-SHA-256 (base64url, no padding) of `userId!identifier` */
export function trustToken(secret: string, userId: string, identifier: string): string {
    return createHmac("sha256", secret).update(`${userId}!${identifier}`).digest("base64url");
}

function sameToken(a: string, b: string): boolean {
    const x = Buffer.from(a), y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
}

type Ctx = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

/** A device trusted for this account after an earlier code, still valid */
async function trustedDevice(ctx: Ctx, userId: string): Promise<boolean> {
    const cookie = ctx.context.createAuthCookie(TRUST_DEVICE_COOKIE, {maxAge: TRUST_DEVICE_MAX_AGE});
    const value = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
    if (!value) return false;
    const [token, identifier] = value.split("!");
    if (!token || !identifier || !sameToken(token, trustToken(ctx.context.secret, userId, identifier))) return false;
    const record = await ctx.context.internalAdapter.findVerificationValue(identifier);
    return !!record && record.value === userId && new Date(record.expiresAt).getTime() > Date.now();
}

export const oauthTwoFactor = () => ({
    id: "oauth-two-factor",
    hooks: {
        after: [{
            // Discord's return (/callback/:id), whatever the screen that began it
            matcher: (context: { path?: string }) =>
                !!context.path && (context.path.startsWith("/callback/") || context.path.startsWith("/oauth2/callback/")),
            handler: createAuthMiddleware(async (ctx) => {
                const signedIn = ctx.context.newSession;
                if (!signedIn?.user || !(signedIn.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled) return;
                const userId = signedIn.user.id;
                if (await trustedDevice(ctx, userId)) return;

                // Not signed in yet: the session Discord opened goes, cookie and record
                deleteSessionCookie(ctx, true);
                await ctx.context.internalAdapter.deleteSession(signedIn.session.token);
                ctx.context.setNewSession(null);

                const identifier = `2fa-${generateRandomString(20)}`;
                const expiresAt = new Date(Date.now() + CHALLENGE_MAX_AGE * 1000);
                await ctx.context.internalAdapter.createVerificationValue({value: userId, identifier, expiresAt});
                // The plugin counts wrong codes on this record, and refuses the challenge without it
                await ctx.context.internalAdapter.createVerificationValue({value: "0", identifier: `2fa-attempts-${identifier}`, expiresAt});
                const challenge = ctx.context.createAuthCookie(TWO_FACTOR_COOKIE, {maxAge: CHALLENGE_MAX_AGE});
                await ctx.setSignedCookie(challenge.name, identifier, ctx.context.secret, challenge.attributes);
                // An untrusted (or expired) device cookie is of no use any more
                expireCookie(ctx, ctx.context.createAuthCookie(TRUST_DEVICE_COOKIE, {maxAge: TRUST_DEVICE_MAX_AGE}));

                ctx.setHeader("location", twoFactorLocation(ctx.context.responseHeaders?.get("location"), ctx.context.baseURL));
            }),
        }],
    },
});
