/**
 * What a page that broke should tell: the connection is down, Solar was updated while the page was open (its
 * files are no longer there), or something failed on our side.
 */
export type ErrorKind = "offline" | "update" | "failure";

/** The browser asks for a file of the previous version, or calls an action the new one no longer has */
const OUTDATED = /loading (css )?chunk|dynamically imported module|importing a module script failed|failed to find server action/i;

export function errorKind(error: unknown, online: boolean): ErrorKind {
    if (!online) return "offline";
    const {name = "", message = ""} = (error ?? {}) as {name?: string; message?: string};
    if (name === "ChunkLoadError" || OUTDATED.test(String(message))) return "update";
    return "failure";
}

export const ERROR_TEXT: Record<ErrorKind, {title: string; text: string; action: string}> = {
    offline: {
        title: "Pas de connexion internet",
        text: "Votre appareil n'est plus relié à internet. Vérifiez votre Wi-Fi ou vos données mobiles, puis réessayez.",
        action: "Réessayer",
    },
    update: {
        title: "Une nouvelle version est en ligne",
        text: "Le site a été mis à jour pendant que cette page était ouverte. Rechargez-la pour continuer.",
        action: "Recharger la page",
    },
    failure: {
        title: "Cette page n'a pas pu s'afficher",
        text: "Le problème vient de notre côté, pas de votre appareil. Réessayez : cela suffit souvent.",
        action: "Réessayer",
    },
};

/** The reference of an error raised on the server: the same one is in its logs */
export function errorReference(error: unknown): string | null {
    const digest = (error as {digest?: unknown} | null)?.digest;
    return typeof digest === "string" && /^[\w-]{1,64}(@\w+)?$/.test(digest) ? digest : null;
}
