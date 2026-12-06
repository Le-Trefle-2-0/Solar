/**
 * The pseudo: the name Solar shows for a member (`displayUsername`), set in Paramètres › Profil or
 * followed from Discord. Optional (empty, Solar shows the full name), free (spaces, accents,
 * emoji, as on Discord), 32 characters at most. Not the username used to sign in, which the
 * profile form never changes.
 */

export const PSEUDO_MAX = 32;

/** As stored: trimmed, spaces collapsed */
export function cleanPseudo(value: unknown): string {
    return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

/** Empty allowed; no control characters, no mention syntax ("<@id>") */
export function isValidPseudo(value: string): boolean {
    return value.length <= PSEUDO_MAX && !/[\u0000-\u001f\u007f]/.test(value) && !/<@/.test(value);
}

export const PSEUDO_ERROR = `Le pseudo fait ${PSEUDO_MAX} caractères au plus, sans retour à la ligne ni « <@ ».`;
