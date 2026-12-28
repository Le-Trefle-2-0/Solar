/**
 * What a link to each page shows once shared (Discord, X, WhatsApp, iMessage…): its title, its text,
 * the headline drawn on its picture (lib/share/picture.tsx) and, on Discord, the buttons under it
 * (lib/share/discord-card.ts). Fixed texts only: a preview is public, whoever the link was meant for,
 * so nothing about a person, an order or an écoute ever goes in here.
 */

import {DISCORD_INVITE_URL} from "@/lib/analytics/google-ads";
import {PARTNERS} from "@/lib/partners";
import type {ShareIcon} from "@/lib/share/icons";

export type ShareArt = "listen" | "team" | "heart" | "bag" | "question" | "document" | "lock" | "partners" | "letter" | "phone" | "solar";

export interface ShareButton {
    label: string;
    /** An address of the site ("/faq"), or a full one */
    href: string;
    emoji?: string;
}

export interface SharePage {
    title: string;
    description: string;
    /** The page, opened by the title of the Discord card; none when its address is personal */
    href?: string;
    /** On the picture: a few words, the title is already beside it. A line break is kept */
    headline: string;
    art: ShareArt;
    /** Solar's pages: the page's icon, in the picture */
    icon?: ShareIcon;
    /** A partner's page: its logo, under public/ */
    logo?: string;
    /** Small print under the text, on Discord */
    note?: string;
    buttons?: ShareButton[];
}

const DISCORD: ShareButton = {label: "Rejoindre le Discord", href: DISCORD_INVITE_URL, emoji: "💬"};
const VOLUNTEER: ShareButton = {label: "Devenir bénévole", href: "/benevoles", emoji: "🍀"};
const DONATE: ShareButton = {label: "Faire un don", href: "/don", emoji: "💚"};
const FAQ: ShareButton = {label: "Questions fréquentes", href: "/faq", emoji: "❓"};

const PUBLIC_PAGES = {
    accueil: {
        href: "/",
        title: "Le Trèfle 2.0 : écoute et soutien moral",
        description: "Besoin de parler ? Des bénévoles vous écoutent, gratuitement et anonymement.",
        headline: "Besoin de parler ?\nOn vous écoute.",
        art: "listen",
        note: "En danger immédiat : 112. Idées suicidaires : 3114, gratuit, jour et nuit.",
        buttons: [DISCORD, VOLUNTEER, DONATE],
    },
    benevoles: {
        href: "/benevoles",
        title: "Devenir bénévole",
        description: "Donnez un peu de votre temps pour une cause qui a du sens : découvrez les postes ouverts au Trèfle 2.0.",
        headline: "Et si vous nous rejoigniez ?",
        art: "team",
        buttons: [{label: "Voir les postes", href: "/benevoles", emoji: "👀"}, FAQ],
    },
    don: {
        href: "/don",
        title: "Faire un don",
        description: "Vos dons gardent notre service d'écoute gratuit et anonyme, et forment nos bénévoles.",
        headline: "Un don, c'est une écoute de plus.",
        art: "heart",
        buttons: [DONATE, {label: "Voir la boutique", href: "/boutique", emoji: "🛍️"}],
    },
    "merci-don": {
        title: "Merci pour votre don",
        description: "Vos dons gardent notre service d'écoute gratuit et anonyme.",
        headline: "Merci pour votre soutien !",
        art: "heart",
        buttons: [DONATE],
    },
    boutique: {
        href: "/boutique",
        title: "La boutique du Trèfle",
        description: "Chaque achat soutient notre service d'écoute, gratuit et anonyme.",
        headline: "La boutique qui soutient l'écoute",
        art: "bag",
        buttons: [{label: "Voir la boutique", href: "/boutique", emoji: "🛍️"}, DONATE],
    },
    commande: {
        title: "Une commande de la boutique",
        description: "Le suivi d'une commande passée dans la boutique du Trèfle 2.0.",
        headline: "Suivi de commande",
        art: "bag",
        buttons: [{label: "Voir la boutique", href: "/boutique", emoji: "🛍️"}],
    },
    conditions: {
        href: "/boutique/conditions",
        title: "Conditions de vente de la boutique",
        description: "Commande, paiement, livraison et retours dans la boutique du Trèfle 2.0.",
        headline: "Conditions de vente",
        art: "document",
        buttons: [{label: "Lire", href: "/boutique/conditions", emoji: "📄"}, {label: "Voir la boutique", href: "/boutique", emoji: "🛍️"}],
    },
    faq: {
        href: "/faq",
        title: "Questions fréquentes",
        description: "Notre fonctionnement, l'anonymat, les écoutes : tout ce que vous voulez savoir sur Le Trèfle 2.0.",
        headline: "Vos questions, nos réponses",
        art: "question",
        buttons: [{label: "Lire les réponses", href: "/faq", emoji: "👀"}, DISCORD],
    },
    legal: {
        href: "/legal",
        title: "Mentions légales",
        description: "Les informations juridiques de l'association Le Trèfle 2.0.",
        headline: "Mentions légales",
        art: "document",
        buttons: [{label: "Lire", href: "/legal", emoji: "📄"}],
    },
    confidentialite: {
        href: "/confidentialite",
        title: "Politique de confidentialité",
        description: "Comment nous protégeons vos données et votre vie privée au Trèfle 2.0.",
        headline: "Vos données sont protégées",
        art: "lock",
        buttons: [{label: "Lire", href: "/confidentialite", emoji: "🔒"}],
    },
    "confidentialite-benevoles": {
        href: "/confidentialite/benevoles",
        title: "Confidentialité des bénévoles",
        description: "Comment Le Trèfle 2.0 traite les données de ses bénévoles dans Solar.",
        headline: "Les données des bénévoles",
        art: "lock",
        buttons: [{label: "Lire", href: "/confidentialite/benevoles", emoji: "🔒"}],
    },
    newsletter: {
        title: "Newsletter du Trèfle 2.0",
        description: "Gérer son abonnement aux nouvelles de l'association.",
        headline: "Les nouvelles du Trèfle",
        art: "letter",
    },
    candidature: {
        title: "Suivi d'une candidature",
        description: "Un lien personnel pour suivre une candidature au Trèfle 2.0 : ne le partagez pas.",
        headline: "Suivi de candidature",
        art: "team",
    },
    vocal: {
        title: "Appel avec un écoutant",
        description: "Un lien personnel vers un appel confidentiel avec Le Trèfle 2.0 : ne le partagez pas.",
        headline: "Votre appel vous attend",
        art: "phone",
    },
} satisfies Record<string, SharePage>;

/**
 * Solar's pages, by the start of their address, the most precise first. Signed out, all of them lead to
 * the sign-in page: what fetches a preview gets /apercu/solar in their place (next.config.ts).
 */
const SOLAR_PAGES: {id: string; path: string; title: string; description: string; icon: ShareIcon}[] = [
    {id: "ecoute", path: "/app/ticket", title: "Écoute", description: "Une écoute, réservée aux bénévoles qui y ont accès.", icon: "ear"},
    {id: "messages", path: "/app/messages", title: "Messages privés", description: "Une conversation privée entre bénévoles.", icon: "chat"},
    {id: "message", path: "/app/m", title: "Un message", description: "Un message d'une discussion de Solar.", icon: "chat"},
    {id: "be", path: "/app/be", title: "Discussion des écoutants", description: "La discussion des bénévoles écoutants.", icon: "ear"},
    {id: "chat", path: "/app/chat", title: "Discussion", description: "La discussion de l'équipe.", icon: "chat"},
    {id: "planning", path: "/app/planning", title: "Planning", description: "Les permanences et les réunions : inscrivez-vous sur un créneau.", icon: "calendar"},
    {id: "permanence", path: "/app/live", title: "Suivi de permanence", description: "La permanence en cours et qui peut répondre.", icon: "headset"},
    {id: "benevoles", path: "/app/benevoles", title: "Bénévoles", description: "L'annuaire des bénévoles de l'association.", icon: "users"},
    {id: "recrutement", path: "/app/recruitments", title: "Recrutement", description: "Les postes, les candidatures et les entretiens.", icon: "clipboard"},
    {id: "historique", path: "/app/admin/history", title: "Historique", description: "Les écoutes terminées.", icon: "history"},
    {id: "statistiques", path: "/app/admin/stats", title: "Statistiques", description: "L'activité de l'association en chiffres.", icon: "chart"},
    {id: "audience", path: "/app/admin/audience", title: "Audience du site", description: "Les visites du site public.", icon: "chart"},
    {id: "charge", path: "/app/admin/charge", title: "Charge des équipes", description: "La répartition du travail entre les équipes.", icon: "chart"},
    {id: "problemes", path: "/app/admin/bugs", title: "Problèmes signalés", description: "Ce que les membres ont signalé.", icon: "bug"},
    {id: "journaux", path: "/app/admin/system", title: "Journaux et diagnostic", description: "L'état technique de Solar.", icon: "terminal"},
    {id: "membres", path: "/app/admin/user", title: "Gestion des bénévoles", description: "Les comptes et les invitations.", icon: "users"},
    {id: "membres", path: "/app/admin/users", title: "Gestion des bénévoles", description: "Les comptes et les invitations.", icon: "users"},
    {id: "configuration", path: "/app/admin", title: "Administration", description: "La gestion et la configuration de Solar.", icon: "settings"},
    {id: "boutique", path: "/app/boutique", title: "Gestion de la boutique", description: "Les articles et les commandes.", icon: "bag"},
    {id: "dons", path: "/app/dons", title: "Dons et factures", description: "Le suivi des dons, des reçus et des factures.", icon: "heart"},
    {id: "newsletters", path: "/app/newsletters", title: "Newsletters", description: "Les newsletters de l'association.", icon: "mail"},
    {id: "nouveautes", path: "/app/nouveautes", title: "Nouveautés de Solar", description: "Ce que chaque version de Solar apporte.", icon: "sparkles"},
    {id: "feuille-de-route", path: "/app/feuille-de-route", title: "Feuille de route", description: "Ce qui arrive bientôt dans Solar.", icon: "map"},
    {id: "parametres", path: "/app/settings", title: "Paramètres", description: "Votre compte, vos notifications et l'accessibilité.", icon: "settings"},
    {id: "parametres", path: "/settings", title: "Paramètres", description: "Votre compte, vos notifications et l'accessibilité.", icon: "settings"},
];

const SOLAR: SharePage = {
    href: "/app",
    title: "Solar",
    description: "L'espace des bénévoles du Trèfle 2.0 : écoutes, planning et discussions.",
    headline: "L'espace des bénévoles",
    art: "solar",
    icon: "home",
    note: "Réservé aux bénévoles de l'association.",
    buttons: [{label: "Ouvrir Solar", href: "/app", emoji: "☀️"}, VOLUNTEER],
};

/** Pages that open one thing (an écoute, a message, a member): on their own, their address leads nowhere */
const NO_PAGE_OF_THEIR_OWN = ["ecoute", "message", "messages", "membres"];

const solarPage = ({id, title, description, icon, path}: typeof SOLAR_PAGES[number]): SharePage => {
    const href = NO_PAGE_OF_THEIR_OWN.includes(id) ? "/app" : path;
    return {...SOLAR, title: `${title} - Solar`, description, headline: title, icon, href, buttons: [{label: "Ouvrir dans Solar", href, emoji: "☀️"}]};
};

export const SHARE_PAGES: Readonly<Record<string, SharePage>> = {
    ...PUBLIC_PAGES,
    solar: SOLAR,
    connexion: {
        ...SOLAR,
        title: "Connexion à Solar",
        href: "/auth/sign-in",
        headline: "Connexion à Solar",
        icon: "login",
        buttons: [{label: "Se connecter", href: "/auth/sign-in", emoji: "🔑"}, VOLUNTEER],
    },
    ...Object.fromEntries(Object.entries(PARTNERS).map(([slug, p]): [string, SharePage] => [`partenaire-${slug}`, {
        title: `${p.name}, partenaire du Trèfle 2.0`,
        description: p.description,
        href: `/partner/${slug}`,
        headline: `${p.name} soutient l'écoute`,
        art: "partners",
        logo: p.logo,
        buttons: [{label: "Découvrir le partenariat", href: `/partner/${slug}`, emoji: "🤝"}, DONATE],
    }])),
    ...Object.fromEntries(SOLAR_PAGES.map(p => [`solar-${p.id}`, solarPage(p)])),
};

export const isShareKey = (key: string) => Object.hasOwn(SHARE_PAGES, key);

/** The preview of an address of Solar; one it does not know is Solar's own */
export function solarShareKey(pathname: string): string {
    const page = SOLAR_PAGES.find(p => pathname === p.path || pathname.startsWith(`${p.path}/`));
    return page ? `solar-${page.id}` : "solar";
}
