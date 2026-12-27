/**
 * An error in words for the person in front of the screen. The API and Better Auth mostly answer with
 * codes or in English ("unauthorized", "Failed to…"): those never show, what the person was doing does.
 */

const FRENCH = /[àâçéèêëîïôùûœ]|(^|[\s'’])(le|la|les|un|une|des|du|votre|vos|est|pas|ce|cette)\s/i;

export function errorText(error: unknown, fallback: string): string {
    const {status, message} = (error ?? {}) as {status?: unknown; message?: unknown};
    // fetch() rejects with a TypeError when nothing answered at all
    if (error instanceof TypeError) return `${sentence(fallback)} Vérifiez votre connexion à Internet, puis réessayez.`;
    if (status === 429) return "Trop de demandes en peu de temps : patientez une minute, puis réessayez.";
    if (typeof status === "number" && status >= 500) return `${sentence(fallback)} Le serveur ne répond pas correctement : réessayez dans un instant.`;
    // Written for the person (a refusal explained by the API, or by this site)
    if (typeof message === "string" && message.includes(" ") && FRENCH.test(message)) return message;
    if (status === 401) return "Votre session a expiré : reconnectez-vous.";
    if (status === 403) return `${sentence(fallback)} Vous n'y avez pas accès.`;
    return sentence(fallback);
}

const sentence = (text: string) => /[.!?…]$/.test(text) ? text : `${text}.`;
