"use server";

import {headers} from "next/headers";
import {APIError} from "better-auth/api";
import {auth} from "@/lib/auth";
import {checkAuthenticatorCode} from "@/lib/security/passwordlessTwoFactor";
import {FRESH_SESSION_MS} from "@/lib/security/accountGuards";

/**
 * A first password for an account that has none (one welcomed with Discord signs in without one,
 * and needs none, two-factor authentication included): a fallback, if Discord is unavailable.
 * Better Auth's own setPassword: only for the signed-in account and only if it has no password yet.
 * Only from a session opened in the last quarter of an hour (sign in again otherwise), which
 * setPassword does not check itself, so a stolen old session cannot turn into a lasting password.
 * With two-factor authentication on, a current code of the authenticator too: the password then
 * stands in for the code to turn it off or read its secret (the two-factor plugin asks for the
 * password of accounts that have one), so a session alone must not be able to choose it.
 */
const SIGN_IN_AGAIN = "Par sécurité, reconnectez-vous avec Discord, puis recommencez.";

type Result = {ok: true} | {error: string; signInAgain?: true; codeRequired?: true};

export async function setFirstPasswordAction(newPassword: string, code?: string): Promise<Result> {
    const requestHeaders = await headers();
    const session = await auth.api.getSession({headers: requestHeaders});
    if (!session) return {error: "Votre session a expiré : reconnectez-vous."};
    if (Date.now() - new Date(session.session.createdAt).getTime() > FRESH_SESSION_MS) return {error: SIGN_IN_AGAIN, signInAgain: true};
    if (typeof newPassword !== "string" || newPassword.length < 8) {
        return {error: "Le mot de passe doit contenir au moins 8 caractères."};
    }
    if (newPassword.length > 128) return {error: "Le mot de passe est trop long (128 caractères au plus)."};

    if ((session.user as {twoFactorEnabled?: boolean | null}).twoFactorEnabled) {
        const check = await checkAuthenticatorCode(await auth.$context, session.user.id, code);
        if (check === "missing") return {error: "Saisissez le code de votre application d'authentification.", codeRequired: true};
        if (check === "wrong") return {error: "Code incorrect.", codeRequired: true};
        if (check === "locked") return {error: "Trop de codes incorrects : réessayez dans un quart d'heure.", codeRequired: true};
    }

    try {
        await auth.api.setPassword({body: {newPassword}, headers: requestHeaders});
        return {ok: true};
    } catch (e) {
        const errorCode = e instanceof APIError ? (e.body as {code?: string} | undefined)?.code : undefined;
        if (errorCode === "PASSWORD_ALREADY_SET") {
            return {error: "Votre compte a déjà un mot de passe : changez-le avec « Changer le mot de passe »."};
        }
        if (errorCode === "SESSION_NOT_FRESH") {
            return {error: SIGN_IN_AGAIN, signInAgain: true};
        }
        if (errorCode === "PASSWORD_TOO_SHORT") return {error: "Le mot de passe doit contenir au moins 8 caractères."};
        if (errorCode === "PASSWORD_TOO_LONG") return {error: "Le mot de passe est trop long."};
        console.error("[setFirstPasswordAction]", errorCode ?? (e instanceof Error ? e.message : e));
        return {error: "Le mot de passe n'a pas pu être enregistré."};
    }
}
