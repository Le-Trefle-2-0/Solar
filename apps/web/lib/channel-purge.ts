/** What emptying a chat channel does, said before confirming (#330). */
export function purgeWarning(count: number, kind: "public" | "volunteers" | "permanence"): string {
    if (count <= 0) return "Il n'y a aucun message à supprimer.";
    const what = count === 1 ? "Le seul message de ce salon sera supprimé" : `Les ${count} messages de ce salon seront supprimés`;
    const discord = kind === "volunteers" ? " Les messages déjà relayés sur Discord y restent." : "";
    return `${what}, pour tout le monde. C'est définitif.${discord} Les écoutes ne sont jamais touchées.`;
}
