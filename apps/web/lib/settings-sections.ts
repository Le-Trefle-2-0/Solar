/**
 * The sections of the configuration area (/app/admin/settings), in menu order. Each one opens
 * to the holders of its permission only: its page checks it, the menu only shows what is open.
 */
export const SETTINGS_SECTIONS = [
    {
        id: "site",
        label: "Site public",
        description: "Le widget d'écoute du site, la page présentant l'équipe et le modèle d'IA qui résume les offres de recrutement.",
        permission: "settings.manage",
    },
    {
        id: "ecoutes",
        label: "Écoutes",
        description: "La fin des nouvelles écoutes avant celle des permanences, les catégories des transmissions et les réponses rapides des bénévoles.",
        permission: "settings.manage",
    },
    {
        id: "planning",
        label: "Planning",
        description: "Les créneaux proposés à la création d'un évènement, et le nombre de permanences par semaine.",
        permission: "settings.manage",
    },
    {
        id: "roles",
        label: "Rôles et permissions",
        description: "Ce que chaque rôle permet, et leur ordre.",
        permission: "roles.manage",
    },
    {
        id: "boutique",
        label: "Boutique",
        description: "Ouverture, livraison, paiement et codes promo de la boutique du site.",
        permission: "shop.manage",
    },
    {
        id: "documents",
        label: "Factures et reçus",
        description: "Les factures de la boutique et les reçus fiscaux des dons : ce qu'ils disent, quand ils partent.",
        permission: "finance.manage",
    },
    {
        id: "newsletter",
        label: "Newsletter",
        description: "Les inscrits à la newsletter du site.",
        permission: "newsletters.manage",
    },
    {
        id: "discord",
        label: "Discord",
        description: "Le bot qui relie Solar au serveur Discord de l'association, et son message quand les écoutes sont suspendues.",
        permission: "settings.manage",
    },
] as const;

export type SettingsSectionId = typeof SETTINGS_SECTIONS[number]["id"];

export const SETTINGS_PATH = "/app/admin/settings";

export const settingsSection = (id: SettingsSectionId) => SETTINGS_SECTIONS.find(s => s.id === id)!;

/** The sections these permissions open (the owner's admin.sudo opens them all). */
export function openSettingsSections(permissions: readonly string[]) {
    const sudo = permissions.includes("admin.sudo");
    return SETTINGS_SECTIONS.filter(s => sudo || permissions.includes(s.permission));
}
