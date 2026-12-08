"use server";

import {headers} from "next/headers";
import {APIError} from "better-auth/api";
import {auth} from "@/lib/auth";

/**
 * A first password for an account that has none (one welcomed with Discord signs in without one,
 * and needs none, two-factor authentication included): a fallback, if Discord is unavailable.
 * Better Auth's own setPassword: only for the signed-in account and only if it has no password yet. Only from a session opened in the last day too
 * (sign in again otherwise), which setPassword does not check itself, so a stolen old session
 * cannot turn into a lasting password.
 */
const FRESH_SESSION_MS = 24 * 60 * 60 * 1000;
const SIGN_IN_AGAIN = "Par sécurité, reconnectez-vous avec Discord, puis recommencez.";

export async function setFirstPasswordAction(newPassword: string): Promise<{ok: true} | {error: string; signInAgain?: true}> {
    const requestHeaders = await headers();
    const session = await auth.api.getSession({headers: requestHeaders});
    if (!session) return {error: "Votre session a expiré : reconnectez-vous."};
    if (Date.now() - new Date(session.session.createdAt).getTime() > FRESH_SESSION_MS) return {error: SIGN_IN_AGAIN, signInAgain: true};
    if (typeof newPassword !== "string" || newPassword.length < 8) {
        return {error: "Le mot de passe doit contenir au moins 8 caractères."};
    }
    if (newPassword.length > 128) return {error: "Le mot de passe est trop long (128 caractères au plus)."};

    try {
        await auth.api.setPassword({body: {newPassword}, headers: requestHeaders});
        return {ok: true};
    } catch (e) {
        const code = e instanceof APIError ? (e.body as {code?: string} | undefined)?.code : undefined;
        if (code === "PASSWORD_ALREADY_SET") {
            return {error: "Votre compte a déjà un mot de passe : changez-le avec « Changer le mot de passe »."};
        }
        if (code === "SESSION_NOT_FRESH") {
            return {error: SIGN_IN_AGAIN, signInAgain: true};
        }
        if (code === "PASSWORD_TOO_SHORT") return {error: "Le mot de passe doit contenir au moins 8 caractères."};
        if (code === "PASSWORD_TOO_LONG") return {error: "Le mot de passe est trop long."};
        console.error("[setFirstPasswordAction]", code ?? (e instanceof Error ? e.message : e));
        return {error: "Le mot de passe n'a pas pu être enregistré."};
    }
}
