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
 * Accounts with a password are left to the plugin (password checked there). A first password is
 * only set with a current code when two-factor authentication is on (app/actions/account-security.ts):
 * otherwise that password would stand in for the code. Wrong codes are counted per account: after
 * MAX_WRONG_CODES in a row, none is checked for LOCK_MS, so the code cannot be found by trying them
 * all (Better Auth's own limit on /two-factor/ is per address, and three paths share it).
 */

export const FRESH_ENABLE_MS = 15 * 60 * 1000;
const MAX_WRONG_CODES = 5;
const LOCK_MS = 15 * 60 * 1000;

/** Every endpoint `allowPasswordless` opens to a session alone, for an account without a password */
const GUARDED = new Set(["/two-factor/enable", "/two-factor/disable", "/two-factor/generate-backup-codes", "/two-factor/get-totp-uri"]);

/** The TOTP options of lib/auth.ts's twoFactor() (Better Auth's defaults) */
const TOTP = {digits: 6, period: 30};

/** Wrong codes per account (one web instance, as Better Auth's own limiter) */
const wrongCodes = new Map<string, { count: number; lockedUntil: number }>();

type CodeCheck = "ok" | "missing" | "wrong" | "locked" | "no-authenticator";
/** What the check needs of Better Auth's context: the database and the key the secret is sealed with */
type SecretsContext = { adapter: { findOne: (query: { model: string; where: { field: string; value: string }[] }) => Promise<unknown> }; secretConfig: unknown };

/**
 * A current code of the account's authenticator. `context`: a Better Auth endpoint's context, or
 * `await auth.$context` in a server action.
 */
export async function checkAuthenticatorCode(context: SecretsContext, userId: string, code: unknown): Promise<CodeCheck> {
    const row = await context.adapter.findOne({model: "twoFactor", where: [{field: "userId", value: userId}]}) as { secret: string } | null;
    if (!row) return "no-authenticator";
    if (typeof code !== "string" || !/^\d{6}$/.test(code)) return "missing";
    const state = wrongCodes.get(userId);
    if (state && state.lockedUntil > Date.now()) return "locked";
    const secret = await symmetricDecrypt({key: context.secretConfig as Parameters<typeof symmetricDecrypt>[0]["key"], data: row.secret});
    if (await createOTP(secret, TOTP).verify(code)) {
        wrongCodes.delete(userId);
        return "ok";
    }
    // After a lock has run out, the count starts again
    const count = (state && state.lockedUntil === 0 ? state.count : 0) + 1;
    wrongCodes.set(userId, {count, lockedUntil: count >= MAX_WRONG_CODES ? Date.now() + LOCK_MS : 0});
    return "wrong";
}

/** For tests: forget the wrong codes counted */
export function resetWrongCodes() {
    wrongCodes.clear();
}

export function codeError(result: Exclude<CodeCheck, "ok" | "no-authenticator">): APIError {
    if (result === "missing") {
        return new APIError("BAD_REQUEST", {code: "TWO_FACTOR_CODE_REQUIRED", message: "Saisissez le code de votre application d'authentification."});
    }
    if (result === "locked") {
        return new APIError("TOO_MANY_REQUESTS", {code: "TOO_MANY_ATTEMPTS", message: "Trop de codes incorrects : réessayez dans un quart d'heure."});
    }
    return new APIError("UNAUTHORIZED", {code: "INVALID_CODE", message: "Code incorrect."});
}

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

                const result = await checkAuthenticatorCode(ctx.context, userId, (ctx.body as { code?: unknown } | undefined)?.code);
                // No authenticator: nothing to protect, the plugin refuses on its own
                if (result === "ok" || result === "no-authenticator") return;
                throw codeError(result);
            }),
        }],
    },
});
