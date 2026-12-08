/*
 * Better Auth's errors, in French, for the sign-in pages. Its messages are English and technical
 * (« Invalid two factor cookie »): a volunteer must read what happened and what to do next.
 */

type AuthError = { code?: string | null; message?: string | null; status?: number | null } | null | undefined;

/** A two-factor challenge no longer valid (expired, too many wrong codes): start the sign-in again */
export function isExpiredChallenge(error: AuthError): boolean {
    return error?.code === "INVALID_TWO_FACTOR_COOKIE" || error?.code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE";
}

/** An error of the sign-in endpoints (password, code, backup code, passkey) */
export function authErrorMessage(error: AuthError, fallback = "Connexion impossible. Réessayez dans un instant."): string {
    switch (error?.code) {
        case "INVALID_EMAIL_OR_PASSWORD":
        case "INVALID_EMAIL":
        case "INVALID_PASSWORD":
            // Also an account with no password at all (welcomed with Discord): Better Auth does not
            // tell them apart, on purpose
            return "Adresse e-mail ou mot de passe incorrect. Si vous vous connectez d'habitude avec Discord, utilisez le bouton Discord.";
        case "CREDENTIAL_ACCOUNT_NOT_FOUND":
            return "Ce compte n'a pas encore de mot de passe : connectez-vous avec Discord, ou utilisez « Mot de passe oublié ? ».";
        case "INVALID_CODE":
        case "INVALID_TWO_FACTOR_AUTHENTICATION":
            return "Code incorrect. Vérifiez l'heure de votre téléphone et réessayez.";
        case "INVALID_BACKUP_CODE":
            return "Code de secours incorrect ou déjà utilisé.";
        case "INVALID_TWO_FACTOR_COOKIE":
            return "La vérification a expiré : reconnectez-vous.";
        case "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
            return "Trop de codes incorrects : reconnectez-vous pour recommencer.";
        case "ACCOUNT_TEMPORARILY_LOCKED":
            return "Trop de codes incorrects : la connexion est bloquée quelques minutes.";
        case "BANNED_USER":
            return "Ce compte est suspendu. Contactez un·e responsable.";
        case "EMAIL_NOT_VERIFIED":
            return "Votre adresse e-mail n'est pas encore vérifiée.";
    }
    if (error?.status === 429) return "Trop de tentatives. Patientez une minute avant de réessayer.";
    return fallback;
}

/**
 * The `?error=` Better Auth puts on the sign-in page after a Discord sign-in that did not go
 * through (errorCallbackURL). Null for none, or for a sign-in the person cancelled on Discord.
 */
export function discordErrorMessage(code: string | null | undefined): string | null {
    if (!code || code === "access_denied") return null;
    switch (code) {
        case "signup_disabled":
        case "account_not_linked":
            return "Ce compte Discord n'est associé à aucun compte Solar. Connectez-vous avec votre e-mail et votre mot de passe, puis associez Discord dans Paramètres › Connexion.";
        case "account_already_linked_to_different_user":
            return "Ce compte Discord est déjà associé à un autre compte Solar.";
        case "BANNED_USER":
            return "Ce compte est suspendu. Contactez un·e responsable.";
        case "state_mismatch":
        case "please_restart_the_process":
        case "no_code":
        case "invalid_code":
            return "La connexion avec Discord a été interrompue. Recommencez depuis cette page.";
    }
    return "La connexion avec Discord n'a pas abouti. Réessayez, ou connectez-vous avec votre e-mail.";
}
