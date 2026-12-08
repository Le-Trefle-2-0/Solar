import {APIError, createAuthMiddleware, getSessionFromCtx} from "better-auth/api";
import {symmetricDecrypt} from "better-auth/crypto";
import {createOTP} from "@better-auth/utils/otp";

/*
 * Two-factor authentication for accounts that sign in with Discord only, without a password.
 *
 * Volunteers are asked to sign in with Discord; those with privileged access must add a second
 * factor (lib/twoFactorGate.ts), and Better Auth asks for the password to turn it on or off. The
 * two-factor plugin runs with `allowPasswordless`: an account with a password still gives it; one
 * without gives the following instead, checked here before the plugin's endpoint runs:
 *
 * - to turn it on: a session opened in the last 15 minutes. Otherwise a stolen session could put
 *   its own authenticator on the account and lock its owner out;
 * - to turn it off, to make new backup codes, or to read the authenticator's secret again: a
 *   current code of the authenticator (`code` in the body). A stolen session alone can neither
 *   remove the second factor nor copy it.
 *
 * Accounts with a password are left to the plugin (password checked there). Wrong codes count
 * against the plugin's limit on /two-factor/ (3 per 10 seconds).
 */

export const FRESH_ENABLE_MS = 15 * 60 * 1000;

/** Every endpoint `allowPasswordless` opens to a session alone, for an account without a password */
const GUARDED = new Set(["/two-factor/enable", "/two-factor/disable", "/two-factor/generate-backup-codes", "/two-factor/get-totp-uri"]);

/** The TOTP options of lib/auth.ts's twoFactor() (Better Auth's defaults) */
const TOTP = {digits: 6, period: 30};

export const passwordlessTwoFactor = () => ({
    id: "passwordless-two-factor",
    hooks: {
        before: [{
            matcher: (context: { path?: string }) => !!context.path && GUARDED.has(context.path),
            handler: createAuthMiddleware(async (ctx) => {
                const session = await getSessionFromCtx(ctx);
                // No session: the plugin's endpoint answers 401 itself
                if (!session) return;
                const userId = session.user.id;
                const credential = await ctx.context.internalAdapter.findCredentialAccount(userId);
                if (credential?.password) return;

                if (ctx.path === "/two-factor/enable") {
                    if (Date.now() - new Date(session.session.createdAt).getTime() > FRESH_ENABLE_MS) {
                        throw new APIError("FORBIDDEN", {
                            code: "SESSION_NOT_FRESH",
                            message: "Par sécurité, reconnectez-vous avec Discord, puis activez la double authentification dans le quart d'heure.",
                        });
                    }
                    return;
                }

                const code = (ctx.body as { code?: unknown } | undefined)?.code;
                const row = await ctx.context.adapter.findOne<{ secret: string; verified?: boolean | null }>({
                    model: "twoFactor",
                    where: [{field: "userId", value: userId}],
                });
                if (!row) return; // Nothing to protect: the plugin refuses on its own
                if (typeof code !== "string" || !/^\d{6}$/.test(code)) {
                    throw new APIError("BAD_REQUEST", {
                        code: "TWO_FACTOR_CODE_REQUIRED",
                        message: "Saisissez le code de votre application d'authentification.",
                    });
                }
                const secret = await symmetricDecrypt({key: ctx.context.secretConfig, data: row.secret});
                if (!await createOTP(secret, TOTP).verify(code)) {
                    throw new APIError("UNAUTHORIZED", {code: "INVALID_CODE", message: "Code incorrect."});
                }
            }),
        }],
    },
});
