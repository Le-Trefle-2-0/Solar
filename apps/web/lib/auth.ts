import {betterAuth} from "better-auth";
import {prismaAdapter} from "better-auth/adapters/prisma";
import prisma from "@/lib/prisma";
import {getResendClient} from "@/lib/resend";
import {renderEmailTemplate} from "@/lib/email-template";
import {ac, admin, bot, manager, newsletterManager, none, training, volunteer} from "./permissions";
// Namespace import to access optional plugins that may not exist in older versions
import {
    admin as adminPlugin,
    bearer,
    jwt,
    openAPI,
    organization,
    twoFactor,
    username
} from "better-auth/plugins";
import {apiKey} from "@better-auth/api-key";
import {userAdditionalFields} from "./security/userFields";
import {fieldsStoppedBy} from "./discordSyncFields";
import {APIError} from "better-auth/api";
import {allowResetEmail} from "./security/resetEmailLimit";
import {escapeHtml} from "./security/escape";
import {RESET_LINK_PREFIX} from "./security/invitationLink";
import {TRUSTED_PROXIES} from "./security/clientAddress";
import {isValidPseudo} from "./pseudo";
import {oauthTwoFactor} from "./security/oauthTwoFactor";
import {passwordlessTwoFactor} from "./security/passwordlessTwoFactor";
import {accountGuards} from "./security/accountGuards";

/** A profile photo (data URL) of about 300 KB at most; the WebSocket service drops larger ones. */
const MAX_AVATAR_LENGTH = 400_000;
/** A profile photo is an image sent as a data URL (the settings page reads the file) */
const AVATAR_DATA_URL = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/** Same key as OWNER_SETTING_KEY in lib/userPermissions.ts and the API. */
const OWNER_SETTING_KEY = "owner_user_id";
import {passkey} from "@better-auth/passkey";
import {expo} from "@better-auth/expo";
import {mcp} from "@better-auth/mcp";
import {cimd} from "@better-auth/cimd";
import {fetchClientMetadataResource} from "@better-auth/cimd/node";
import {MCP_CONSENT_PAGE, MCP_RESOURCE, MCP_SCOPES} from "./mcp/config";

/** OAuth provider endpoints no screen uses (the /admin/oauth2/… ones fall under /admin/ below) */
const MCP_CLOSED_ENDPOINTS = new Set([
    "/oauth2/create-client", "/oauth2/get-client", "/oauth2/get-clients", "/oauth2/update-client",
    "/oauth2/delete-client", "/oauth2/client/rotate-secret", "/oauth2/update-consent",
]);

// No sign-in by e-mail code: the app never offered it, and it bypassed the second factor and
// could send codes to any address (#251, #252).
const pluginList: any[] = [
    adminPlugin({
        ac, roles: {
            training, volunteer, manager, bot, admin, newsletterManager, none
        },
        // Its endpoints are blocked in hooks.before; kept for the role/ban columns it manages
        adminRoles: ['admin'],
        // Also applied when a stored role is empty, so it must grant nothing
        defaultRole: 'none',
    }),
    organization(),
    // Accounts that sign in with Discord only have no password to confirm it with: they give a
    // recent sign-in to turn it on, a current code to turn it off (passwordlessTwoFactor)
    twoFactor({allowPasswordless: true}),
    passwordlessTwoFactor(),
    // The pseudo Solar shows (displayUsername) is free text, checked here too (lib/pseudo.ts)
    username({displayUsernameValidator: isValidPseudo}),
    apiKey({
        rateLimit: {
            enabled: false
        },
        // better-auth 1.7 calls the owner column `referenceId`; keep the existing `userId`
        // column, which the API reads (#244)
        schema: {apikey: {fields: {referenceId: "userId"}}},
    }),
    jwt({
        jwt: {
            expirationTime: "15m",
            // The API, the realtime and the voice services check that this session is still
            // open: signing out or resetting the password ends their access at once (#276)
            // Never the photo nor the banner: as data URLs (Discord's can be animated, up to a few
            // MB) they made the token too big for request headers and the realtime handshake, and
            // nothing reads them from the token
            definePayload: ({user, session}) => {
                const {image: _image, banner: _banner, ...rest} = user as typeof user & {banner?: unknown};
                return {...rest, sid: session.id};
            },
        },
    }),
    // The app signs in with cookies only: a session token sent as "Authorization: Bearer", and
    // the set-auth-token response header, only when explicitly enabled
    ...(process.env.AUTH_BEARER_TOKENS === "true" ? [bearer()] : []),
    passkey(),
    // Discord, then the second factor for accounts that have one. Before expo(): the mobile app's
    // return link must already be the code step when the Expo plugin adds the cookies to it
    oauthTwoFactor(),
    // The mobile app (apps/mobile): signs in from its own scheme, keeps the session in the
    // device's keychain and sends it as a cookie header
    expo(),
    // After expo(): what a session alone may not do (recent sign-in to add a way in or change the
    // address), and the mobile Discord sign-in kept to the app that began it
    accountGuards(),
    // AI clients (Claude, ChatGPT…) through the MCP server (/api/mcp): an OAuth 2.1 provider
    // whose tokens are signed by the jwt plugin above and bound to that endpoint only. A member
    // signs in as usual, then allows the client on the consent page (app/oauth/consent).
    mcp({
        resource: MCP_RESOURCE,
        loginPage: MCP_CONSENT_PAGE,
        consentPage: MCP_CONSENT_PAGE,
        scopes: ["openid", "profile", "email", "offline_access", ...MCP_SCOPES],
        // Clients register themselves: by their own metadata document (CIMD, below), or the
        // older way, by posting it (most clients still do). A registration gives nothing by
        // itself: a member has to allow the client, and its tokens carry that member's rights
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultScopes: ["openid", "profile", "offline_access", "solar:read"],
        clientRegistrationAllowedScopes: ["openid", "profile", "email", "offline_access", ...MCP_SCOPES],
        // Some MCP clients leave application_type out
        clientRegistrationDefaultApplicationType: "infer",
    }),
    cimd({fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28"}),
];

// The OpenAPI reference loads a third-party script: development only (#282)
if (process.env.NODE_ENV !== "production") pluginList.push(openAPI());

// Development-friendly base URL and trusted origins
const IS_DEV = process.env.NODE_ENV !== "production";
const APP_URL = process.env.BETTER_AUTH_URL || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
if (!process.env.BETTER_AUTH_URL && !process.env.NEXT_PUBLIC_APP_URL) {
    console.warn("[auth] BETTER_AUTH_URL or NEXT_PUBLIC_APP_URL not set, falling back to http://localhost:3000");
}
const DEFAULT_DEV_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"];
/** The mobile app's scheme (apps/mobile/app.json), the origin its requests carry. */
const MOBILE_ORIGIN = "solar://";
const TRUSTED_ORIGINS = Array.from(new Set(IS_DEV ? [APP_URL, ...DEFAULT_DEV_ORIGINS, MOBILE_ORIGIN] : [APP_URL, MOBILE_ORIGIN]));

export const auth = betterAuth({
    // Allow non-secure http origin in development and make origins explicit
    baseURL: APP_URL,
    trustedOrigins: TRUSTED_ORIGINS,
    advanced: {
        // Disable secure cookies on http during development so OAuth works on localhost
        useSecureCookies: !IS_DEV,
        // Rate limits per client: X-Forwarded-For is read from the right, past our proxies.
        // Without this, any request with two addresses in it fell into one bucket shared by
        // everyone, which a single client could exhaust to block every sign-in.
        ipAddress: {trustedProxies: TRUSTED_PROXIES},
    },
    user: {
        additionalFields: userAdditionalFields,
        // From the settings page: the new address is confirmed through a link sent to it
        changeEmail: {enabled: true},
        // Nobody deletes their own account: an administrator does, from the Bénévoles tab (deleteUserAction)
        deleteUser: {enabled: false},
    },
    database: prismaAdapter(prisma, {
        provider: "mysql", // or "mysql", "postgresql", ...etc
    }),
    emailAndPassword: {
        enabled: true,
        async sendResetPassword(data, request) {
            // At most a few reset e-mails per address and per hour, whoever asks (#252)
            if (!allowResetEmail(data.user.email)) {
                console.warn("[auth] reset e-mail skipped: too many requests for this address");
                return;
            }
            console.log(`[auth] sendResetPassword triggered for ${data.user.email}`);
            const resend = getResendClient();

            const title = "Réinitialisation de mot de passe";
            const subject = "Le Trèfle 2.0 - Réinitialisation de mot de passe";
            const buttonText = "Réinitialiser mon mot de passe";

            const content = `
                <p>Bonjour ${escapeHtml(data.user.name || "")},</p>
                <p>Une demande de réinitialisation de mot de passe a été effectuée pour votre compte Le Trèfle 2.0.</p>
                <p>Cliquez sur le bouton ci-dessous pour choisir un nouveau mot de passe :</p>
                <div style="text-align: center; margin: 30px 0;">
                    <a href="${data.url}" class="button" style="color: white !important;">${buttonText}</a>
                </div>
                <p>Ce lien expirera bientôt.</p>
                <p>Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet e-mail.</p>
            `;

            const {html} = renderEmailTemplate({
                title,
                content,
            });

            console.log(`[auth] Sending reset email via Resend to ${data.user.email}`);
            const {error} = await resend.emails.send({
                from: "Le Trèfle 2.0 <noreply@solar.letrefle.org>",
                to: data.user.email,
                subject,
                html,
            });
            if (error) {
                console.error("[auth] Resend error sending email:", error);
            }
        },
        autoSignIn: true,
        // A new password closes every open session, including the one that may have leaked (#276)
        revokeSessionsOnPasswordReset: true,
        // Any other link still pending goes too: an invitation's lasts for days, and must not be
        // able to change a password chosen since from another link
        async onPasswordReset({user}) {
            await prisma.verification.deleteMany({where: {value: user.id, identifier: {startsWith: RESET_LINK_PREFIX}}})
                .catch(e => console.error("[auth] pending reset links not removed:", e));
        },
    },
    // Only used to confirm a new address from the settings page: the link goes to the new
    // address, and the e-mail changes once it is opened. Nothing is sent at sign-up.
    emailVerification: {
        sendOnSignUp: false,
        autoSignInAfterVerification: false,
        async sendVerificationEmail({user, url}) {
            // A few per address and per hour, like the reset e-mails (#252)
            if (!allowResetEmail(`verify:${user.email}`)) {
                console.warn("[auth] verification e-mail skipped: too many requests for this address");
                return;
            }
            const content = `
                <p>Bonjour ${escapeHtml(user.name || "")},</p>
                <p>Vous avez demandé à utiliser cette adresse pour votre compte Le Trèfle 2.0.</p>
                <p>Cliquez sur le bouton ci-dessous pour la confirmer :</p>
                <div style="text-align: center; margin: 30px 0;">
                    <a href="${url}" class="button" style="color: white !important;">Confirmer cette adresse</a>
                </div>
                <p>Ce lien expirera bientôt.</p>
                <p>Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet e-mail : rien ne changera.</p>
            `;
            const {html} = renderEmailTemplate({title: "Confirmation de votre nouvelle adresse", content});
            const {error} = await getResendClient().emails.send({
                from: "Le Trèfle 2.0 <noreply@solar.letrefle.org>",
                to: user.email,
                subject: "Le Trèfle 2.0 - Confirmation de votre nouvelle adresse e-mail",
                html,
            });
            if (error) console.error("[auth] Resend error sending verification e-mail:", error);
        },
    },
    // Better Auth's limiter (in memory: one web instance). Server-side auth.api calls are not
    // counted, so password changes go through the client endpoints (#252).
    rateLimit: {
        enabled: true,
        window: 60,
        max: 100,
        customRules: {
            "/sign-in/email": {window: 60, max: 5},
            "/sign-in/username": {window: 60, max: 5},
            "/change-password": {window: 300, max: 5},
            "/request-password-reset": {window: 300, max: 3},
            "/change-email": {window: 300, max: 3},
            "/reset-password": {window: 300, max: 5},
            "/two-factor/verify-totp": {window: 60, max: 5},
            "/two-factor/verify-backup-code": {window: 60, max: 5},
        },
    },
    hooks: {
        before: async (context) => {
            const path = (context as any)?.request?.url || (context as any)?.path || "";
            // Better Auth's admin endpoints (set-role, ban, remove-user, impersonate...) only know
            // role names and would bypass the owner and the role hierarchy. Users and roles are
            // managed through the API and server actions instead.
            const endpoint = (context as any)?.path || "";
            if (endpoint.startsWith("/admin/") || path.includes("/api/auth/admin/")) {
                throw new APIError("FORBIDDEN", {message: "Not available"});
            }
            // Plugin endpoints no screen of the app calls stay closed unless explicitly enabled:
            // API keys (the bot's key is made by the API itself), sign-in by username,
            // organizations. Checked on the matched endpoint, before its body is validated.
            if ((endpoint.startsWith("/api-key/") && process.env.AUTH_API_KEY_ENDPOINTS !== "true")
                || ((endpoint === "/sign-in/username" || endpoint === "/is-username-available")
                    && process.env.AUTH_USERNAME_SIGN_IN !== "true")
                || (endpoint.startsWith("/organization/") && process.env.AUTH_ORGANIZATIONS !== "true")) {
                throw new APIError("NOT_FOUND", {message: "Not available"});
            }
            // AI clients (mcp plugin): they register themselves (/oauth2/register); members only
            // allow them, list them and take their access back (/oauth2/get-consents, settings).
            // Clients made, read or changed by hand, and consents widened, are not for anyone
            if (MCP_CLOSED_ENDPOINTS.has(endpoint)) {
                throw new APIError("NOT_FOUND", {message: "Not available"});
            }
            // Verification e-mails only follow a change of address from the settings page: nobody
            // may ask for one directly (it would send e-mails to any unverified account)
            if (endpoint === "/send-verification-email") {
                throw new APIError("NOT_FOUND", {message: "Not available"});
            }
            // Without e-mail verification configured, no verification link is ever sent: its
            // tokens are not parsed at all until it is (emailVerification or user.changeEmail)
            const authOptions = (context as any)?.context?.options;
            if (endpoint === "/verify-email" && !authOptions?.emailVerification?.sendVerificationEmail
                && !authOptions?.user?.changeEmail?.enabled) {
                throw new APIError("NOT_FOUND", {message: "Not available"});
            }
            // Profile fields: bounded, an avatar is a small image (#262)
            if (endpoint === "/update-user") {
                const body = ((context as any)?.body ?? {}) as { name?: unknown; image?: unknown; firstName?: unknown; lastName?: unknown };
                if (body.name !== undefined && (typeof body.name !== "string" || body.name.length > 100)) {
                    throw new APIError("BAD_REQUEST", {message: "Nom trop long (100 caractères au plus)."});
                }
                // Copied into the membership register when the account is closed (191 characters
                // there): longer, the closure failed every time and the account could not be removed
                for (const field of [body.firstName, body.lastName]) {
                    if (field !== undefined && field !== null && (typeof field !== "string" || field.length > 100)) {
                        throw new APIError("BAD_REQUEST", {message: "Prénom ou nom trop long (100 caractères au plus)."});
                    }
                }
                if (body.image !== undefined && body.image !== null
                    && (typeof body.image !== "string" || body.image.length > MAX_AVATAR_LENGTH)) {
                    throw new APIError("BAD_REQUEST", {message: "Image de profil trop lourde."});
                }
                // An image sent with the request, never an address: every member's browser would
                // load it from elsewhere, telling that server who reads the chat, and when
                if (typeof body.image === "string" && !AVATAR_DATA_URL.test(body.image)) {
                    throw new APIError("BAD_REQUEST", {message: "Choisissez une image (JPEG, PNG, WebP ou GIF)."});
                }
                // Synced with Discord: a pseudo or photo set here stops that field's sync
                // (databaseHooks.user.update below), so the next sync keeps it
            }
            if (path.includes("sign-up")) {
                // Accounts are created by invitation only (Bénévoles tab). The first, the owner's, is
                // made on the server with `npm run setup:admin`: open to the web, the first visitor of
                // a new install (its name is public as soon as it has a certificate) became its owner.
                // AUTH_FIRST_SIGN_UP=true opens it again for that first account only.
                const firstAllowed = process.env.AUTH_FIRST_SIGN_UP === "true" && await prisma.user.count() === 0;
                if (!firstAllowed) {
                    throw new APIError("FORBIDDEN", {message: "Les comptes sont créés sur invitation."});
                }
            }
            return context;
        }
    },
    databaseHooks: {
        session: {
            create: {
                // A Discord sign-in on an account with two-factor authentication: the code is then
                // asked for, as after a password (oauthTwoFactor, #251)
                // Every sign-in (website, desktop or mobile app, any method): the Bénévoles page
                // shows it, to spot accounts that no longer come
                after: async (session) => {
                    await prisma.user.update({where: {id: session.userId}, data: {lastLoginAt: new Date()}})
                        .catch(e => console.error("[auth] lastLoginAt not recorded:", e));
                },
            },
        },
        user: {
            update: {
                // The member's own profile edit (update-user): a pseudo or photo set by hand while
                // it follows Discord stops that field's sync, instead of being overwritten by the
                // next one. Only once the update passed every check, right before it is written
                before: async (data, ctx) => {
                    const endpoint = ctx as { path?: string; context?: { session?: { user?: { id?: string } } } } | null;
                    const id = endpoint?.path === "/update-user" ? endpoint.context?.session?.user?.id : undefined;
                    if (!id || !["displayUsername", "username", "image"].some(k => data[k] !== undefined)) return;
                    const current = await prisma.user.findUnique({
                        where: {id},
                        select: {discordSync: true, discordSyncName: true, discordSyncImage: true, displayUsername: true, username: true, image: true},
                    });
                    const stopped = fieldsStoppedBy(current, data);
                    if (Object.keys(stopped).length) await prisma.user.update({where: {id}, data: stopped});
                },
            },
            create: {
                // The very first account (created at setup, sign-up is closed afterwards) owns the app
                after: async (user) => {
                    const owner = await prisma.settings.findUnique({where: {key: OWNER_SETTING_KEY}});
                    if (owner?.value) return;
                    const topRole = await prisma.role.findFirst({orderBy: {weight: "desc"}, select: {name: true}});
                    await prisma.$transaction([
                        prisma.settings.create({data: {key: OWNER_SETTING_KEY, value: user.id}}),
                        prisma.user.update({where: {id: user.id}, data: {role: topRole?.name ?? "none"}}),
                    ]);
                },
            },
        },
    },
    plugins: pluginList as any,
    account: {
        accountLinking: {
            enabled: true,
            allowDifferentEmails: true
        }
    },
    socialProviders: {
        discord: {
            clientId: process.env.DISCORD_CLIENT_ID as string,
            clientSecret: process.env.DISCORD_CLIENT_SECRET as string,
            // Discord can only be linked to an existing (invited) account
            disableSignUp: true,
        }
    }
});