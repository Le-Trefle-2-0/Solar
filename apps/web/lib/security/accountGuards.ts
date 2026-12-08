import {APIError, createAuthMiddleware, getSessionFromCtx} from "better-auth/api";
import prisma from "../prisma";

/*
 * What a session alone may not do, however it was obtained.
 *
 * A session cookie can leak (a shared computer at the association, malware, a script in the page).
 * Better Auth asks for nothing more than that cookie to add a way of signing in or to move the
 * account elsewhere, so a stolen session could outlive its own revocation. Each of these is only
 * allowed from a sign-in of the last quarter of an hour (SESSION_NOT_FRESH otherwise: the page
 * offers « Se reconnecter »):
 *
 * - a new security key (/passkey/…): a sign-in of its own that skips the second factor;
 * - a Discord account linked (/link-social): another way in;
 * - a new e-mail address (/change-email): the reset links would go there.
 *
 * The mobile app's Discord sign-in passes through /expo-authorization-proxy, which hands the browser
 * that opens it the cookie binding a pending Discord flow to that browser. Anyone could start a flow
 * and send its link to someone else: that browser would then finish it (signed into the sender's
 * account, or the victim's Discord linked to it). So the proxy only serves a sign-in begun by the
 * app (its return link is the app's, never a web page, never a link of an account), and a browser
 * that follows such a flow to its end keeps no session: the app gets it through its return link.
 */

export const FRESH_SESSION_MS = 15 * 60 * 1000;

const FRESH_PATHS = new Set([
    "/passkey/generate-register-options",
    "/passkey/verify-registration",
    "/link-social",
    "/change-email",
]);

/** Same as getAuthStateVerificationIdentifier (@better-auth/core/utils/state) */
const authStateIdentifier = (state: string) => `auth-state:${state}`;

/** The app's return link: its own scheme (solar://, exp:// in development), never http(s) */
export function isAppLink(value: unknown): boolean {
    if (typeof value !== "string") return false;
    try {
        const protocol = new URL(value).protocol;
        return protocol !== "http:" && protocol !== "https:" && protocol !== "javascript:" && protocol !== "data:";
    } catch {
        return false;
    }
}

/** The cookies of a session, which a browser following the app's flow must not keep */
const SESSION_COOKIE = /(^|[._])(session_token|session_data|dont_remember)=/;

const REVOKING_PATHS = new Set(["/revoke-sessions", "/revoke-other-sessions", "/change-password"]);

export const accountGuards = () => ({
    id: "account-guards",
    hooks: {
        before: [{
            // Signing the other sessions out: the phones registered by them go with them (deleted
            // with their session), and so do those registered before phones were tied to a session
            matcher: (context: { path?: string }) => !!context.path && REVOKING_PATHS.has(context.path),
            handler: createAuthMiddleware(async (ctx) => {
                const body = (ctx.body ?? {}) as {revokeOtherSessions?: boolean};
                if (ctx.path === "/change-password" && body.revokeOtherSessions !== true) return;
                const session = await getSessionFromCtx(ctx);
                if (!session) return;
                await prisma.pushDevice.deleteMany({where: {userId: session.user.id, sessionId: null}}).catch(() => undefined);
            }),
        }, {
            matcher: (context: { path?: string }) => !!context.path && FRESH_PATHS.has(context.path),
            handler: createAuthMiddleware(async (ctx) => {
                const session = await getSessionFromCtx(ctx);
                // No session: the endpoint answers 401 itself
                if (!session) return;
                if (Date.now() - new Date(session.session.createdAt).getTime() > FRESH_SESSION_MS) {
                    throw new APIError("FORBIDDEN", {
                        code: "SESSION_NOT_FRESH",
                        message: "Par sécurité, reconnectez-vous, puis recommencez dans le quart d'heure.",
                    });
                }
            }),
        }, {
            matcher: (context: { path?: string }) => context.path === "/expo-authorization-proxy",
            handler: createAuthMiddleware(async (ctx) => {
                const refuse = () => {
                    throw new APIError("BAD_REQUEST", {message: "Lien de connexion invalide : recommencez depuis l'application."});
                };
                const raw = (ctx.query as { authorizationURL?: unknown } | undefined)?.authorizationURL;
                if (typeof raw !== "string") return refuse();
                let state: string | null = null;
                try {
                    state = new URL(raw).searchParams.get("state");
                } catch {
                    return refuse();
                }
                if (!state) return refuse();
                const record = await ctx.context.internalAdapter.findVerificationValue(authStateIdentifier(state));
                if (!record || new Date(record.expiresAt).getTime() < Date.now()) return refuse();
                let data: { callbackURL?: unknown; link?: unknown } = {};
                try {
                    data = JSON.parse(record.value);
                } catch {
                    return refuse();
                }
                // Only a sign-in the app began: never a link of an account, never a web page's flow
                if (data.link || !isAppLink(data.callbackURL)) return refuse();
            }),
        }],
        after: [{
            matcher: (context: { path?: string }) =>
                !!context.path && (context.path.startsWith("/callback/") || context.path.startsWith("/oauth2/callback/")),
            handler: createAuthMiddleware(async (ctx) => {
                const headers = ctx.context.responseHeaders;
                if (!headers || !isAppLink(headers.get("location"))) return;
                // The Expo plugin (before this one) has put the cookies in the app's return link
                const cookies = headers.getSetCookie();
                if (!cookies.some(c => SESSION_COOKIE.test(c))) return;
                headers.delete("set-cookie");
                for (const cookie of cookies) {
                    if (!SESSION_COOKIE.test(cookie)) headers.append("set-cookie", cookie);
                }
            }),
        }],
    },
});
