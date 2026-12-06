/**
 * The guided tour (#82): shown at first sign-in, and again from Paramètres › Profil. It takes the
 * volunteer through the real interface, one element at a time (under a green halo), and has them
 * use it. It follows what the member may do:
 * - in training (watching écoutes, not answering): short, the planning, the permanence's chat and a
 *   demonstration écoute to watch;
 * - écoutant·e: the planning, then a demonstration écoute (/app/demo, made-up data, nothing sent)
 *   they answer, close and write the transmission of; the discussions, private messages, account;
 * - référent·e (attributing écoutes): the permanence's live board too;
 * - an administration access: a visit of the pages open to them, and the way back.
 * Played by components/tour/tour-provider.tsx.
 */

import {ADMIN_PATH, firstAdminPage, openAdminPages} from "@/lib/admin-pages";
import {openSettingsSections} from "@/lib/settings-sections";

/**
 * What lets the volunteer go on:
 * - "next": the "Suivant" button (the element is shown, not usable);
 * - "click": a click on the element (a link, a button), which does what it does;
 * - an event of the demonstration (e.g. its answer sent), the element being usable meanwhile.
 */
export type TourAction = "next" | "click" | {event: TourEvent};

/** What the demonstration écoute tells the tour */
export type TourEvent = "demo-sent" | "demo-transmitted";

export type TourStep = {
    id: string;
    title: string;
    text: string;
    /** The elements shown (CSS selectors, their union); none: a card in the middle of the screen */
    target?: string[];
    action: TourAction;
    /** The page it happens on: the tour goes there for a "next" step, waits for it otherwise */
    path?: string;
    /** In the menu: opened on a phone (it is a panel there), closed for the others */
    inMenu?: boolean;
    /** Left out when its element is not on the page (e.g. no permanence needing anyone) */
    optional?: boolean;
    /** The demonstration écoute is in the menu during this step */
    demo?: boolean;
    /** A button besides "Suivant": its label and where it leads (the tour ends there) */
    link?: {label: string; href: string};
};

export const DEMO_PATH = "/app/demo";

const menu = (href: string) => `[data-sidebar="content"] a[href="${href}"]`;

/** Who the tour is for: what their roles let them do */
export interface TourProfile {
    needsTwoFactor: boolean;
    /** Effective permissions (admin.sudo stands for all) */
    permissions: readonly string[];
}

/** How far the tour goes */
export type TourLevel = "training" | "listener" | "referent";

export function tourLevel(permissions: readonly string[]): TourLevel {
    const has = (p: string) => permissions.includes("admin.sudo") || permissions.includes(p);
    if (has("tickets.attribute")) return "referent";
    return has("tickets.send_message") ? "listener" : "training";
}

const welcome = (training: boolean): TourStep => ({
    id: "welcome",
    title: "Bienvenue sur Solar",
    text: training
        ? "Solar est l'application des bénévoles du Trèfle. Pour votre formation, je vous montre l'essentiel en une minute, et c'est vous qui cliquez. Vous pouvez quitter la visite à tout moment, et la refaire depuis vos paramètres."
        : "Solar est l'application des bénévoles du Trèfle. En quelques minutes, je vous montre l'essentiel, et c'est vous qui cliquez. Vous pouvez quitter la visite à tout moment, et la refaire depuis vos paramètres.",
    action: "next",
});

const planningSteps: TourStep[] = [
    {
        id: "planning-link",
        title: "Le planning",
        text: "Ouvrons le planning : cliquez sur « Planning ».",
        target: [menu("/app/planning")],
        action: "click",
        inMenu: true,
    },
    {
        id: "planning",
        title: "S'inscrire à une permanence",
        text: "Chaque jour, ses permanences. Cliquez sur l'une d'elles pour vous inscrire : jusqu'au lundi 12h de la semaine, c'est direct ; ensuite, c'est une demande qu'un·e référent·e valide.",
        target: ['[data-tour="planning-week"]'],
        path: "/app/planning",
        action: "next",
    },
];

const twoFactor: TourStep = {
    id: "two-factor",
    title: "Activez la double authentification",
    text: "Votre rôle comporte des accès à responsabilités : ils restent suspendus tant que la double authentification n'est pas activée sur votre compte.",
    action: "next",
    link: {label: "Activer maintenant", href: "/app/settings?section=security"},
};

/** In training: the planning, the permanence's chat, an écoute to watch */
function trainingSteps(needsTwoFactor: boolean): TourStep[] {
    return [
        welcome(true),
        ...planningSteps,
        {
            id: "permanence",
            title: "Pendant la permanence",
            text: "Le soir de votre permanence, l'équipe échange ici : les écoutant·es, les référent·es et vous. N'hésitez pas à y poser vos questions.",
            target: [menu("/app/chat")],
            action: "next",
            inMenu: true,
        },
        {
            id: "demo-link",
            title: "Les écoutes",
            text: "Pendant votre formation, vous suivez des écoutes aux côtés d'un·e écoutant·e. En voici une de démonstration : ouvrez-la.",
            target: [menu(DEMO_PATH)],
            action: "click",
            inMenu: true,
            demo: true,
        },
        {
            id: "demo-messages",
            title: "Suivre une écoute",
            text: "La personne écrit ici, et l'écoutant·e lui répond. Vous lisez l'échange en direct, sans y écrire. Rassurez-vous : ici, c'est une démonstration, personne ne lit ces messages.",
            target: ['[data-tour="demo-messages"]'],
            path: DEMO_PATH,
            action: "next",
            demo: true,
        },
        ...(needsTwoFactor ? [twoFactor] : []),
        {
            id: "end",
            title: "C'est parti !",
            text: "Vous avez l'essentiel pour vos premières permanences. Une question ? Un·e référent·e est là pour vous : écrivez-lui en message privé. Quand vous deviendrez écoutant·e, refaites la visite depuis vos paramètres : elle vous montrera la suite.",
            action: "next",
        },
    ];
}

/** The administration pages open to the member, for the tour's text: "Bénévoles, Statistiques et Configuration" */
function adminSummary(permissions: readonly string[]): string {
    const labels: string[] = openAdminPages(permissions).map(p => p.label);
    if (openSettingsSections(permissions).length > 0) labels.push("la configuration");
    if (labels.length <= 1) return labels.join("");
    return `${labels.slice(0, -1).join(", ")} et ${labels.at(-1)}`;
}

function adminSteps(permissions: readonly string[]): TourStep[] {
    const first = firstAdminPage(permissions);
    if (!first) return [];
    const summary = adminSummary(permissions);
    return [
        {
            id: "admin-link",
            title: "L'administration",
            text: "Vos rôles vous donnent des accès d'administration, rassemblés derrière cette entrée : ouvrez-la.",
            target: [menu(ADMIN_PATH)],
            action: "click",
            inMenu: true,
        },
        {
            id: "admin-menu",
            title: "Son menu",
            text: `Le menu devient celui de l'administration, avec ce qui vous est ouvert : ${summary}.`,
            target: ['[data-sidebar="content"]'],
            path: first,
            action: "next",
            inMenu: true,
        },
        {
            id: "admin-back",
            title: "Retour à Solar",
            text: "Et pour revenir aux écoutes et aux discussions : « Retour à Solar ». Cliquez dessus.",
            target: ['[data-tour="admin-back"]'],
            path: first,
            action: "click",
            inMenu: true,
        },
    ];
}

export function tourSteps({needsTwoFactor, permissions}: TourProfile): TourStep[] {
    const level = tourLevel(permissions);
    if (level === "training") return trainingSteps(needsTwoFactor);
    const steps: TourStep[] = [
        welcome(false),
        {
            id: "menu",
            title: "Le menu",
            text: "Tout Solar est ici : l'accueil, les discussions, le planning, puis vos écoutes et vos messages privés. Sur téléphone, il s'ouvre avec le bouton en haut à gauche.",
            target: ['[data-sidebar="content"]'],
            action: "next",
            inMenu: true,
        },
        {
            id: "home-next",
            title: "Vos prochaines permanences",
            text: "L'accueil vous montre vos prochaines permanences, et ce qui vous attend : une écoute à reprendre, une transmission à rédiger.",
            target: ['section[aria-labelledby="home-mes-prochaines-permanences"]'],
            path: "/app",
            action: "next",
            optional: true,
        },
        {
            id: "home-needed",
            title: "On a besoin de vous",
            text: "Les créneaux où il manque des bénévoles : un clic sur « M'inscrire » suffit.",
            target: ['section[aria-labelledby="home-on-a-besoin-de-vous"]'],
            path: "/app",
            action: "next",
            optional: true,
        },
        ...planningSteps,
        {
            id: "demo-link",
            title: "Vos écoutes",
            text: "Pendant une permanence, les écoutes qui vous sont confiées apparaissent ici. Pour vous entraîner, en voici une de démonstration : ouvrez-la.",
            target: [menu(DEMO_PATH)],
            action: "click",
            inMenu: true,
            demo: true,
        },
        {
            id: "demo-messages",
            title: "Une écoute",
            text: "La personne vous écrit ici. Rassurez-vous : c'est une démonstration, rien n'est envoyé et personne ne lit ces messages.",
            target: ['[data-tour="demo-messages"]'],
            path: DEMO_PATH,
            action: "next",
            demo: true,
        },
        {
            id: "demo-answer",
            title: "Répondez-lui",
            text: "Écrivez-lui quelques mots, puis appuyez sur Entrée (ou sur la flèche).",
            target: ['[data-tour="demo-input"]'],
            path: DEMO_PATH,
            action: {event: "demo-sent"},
            demo: true,
        },
        {
            id: "demo-reply",
            title: "Elle vous répond",
            text: "Ses réponses arrivent au fil de l'échange. Prenez le temps : il n'y a pas de bonne réponse à donner vite.",
            target: ['[data-tour="demo-reply"]'],
            path: DEMO_PATH,
            action: "next",
            demo: true,
        },
        {
            id: "demo-info",
            title: "Les informations de l'écoute",
            text: "Ce bouton montre ce que l'on sait de l'écoute : cliquez dessus.",
            target: ['[data-tour="demo-info"]'],
            path: DEMO_PATH,
            action: "click",
            demo: true,
        },
        {
            id: "demo-info-panel",
            title: "Ce que l'on sait",
            text: "D'où vient la personne, depuis quand elle attend, qui suit l'écoute. Elle reste anonyme.",
            target: ['[data-tour="demo-info-panel"]'],
            path: DEMO_PATH,
            action: "next",
            demo: true,
        },
        {
            id: "demo-close",
            title: "Fermer l'écoute",
            text: "Quand l'échange est terminé, fermez l'écoute avec ce bouton.",
            target: ['[data-tour="demo-close"]'],
            path: DEMO_PATH,
            action: "click",
            demo: true,
        },
        {
            id: "demo-close-confirm",
            title: "Confirmez",
            text: "Solar vous demande de confirmer : une écoute fermée ne se rouvre pas.",
            target: ['[data-tour="demo-close-confirm"]'],
            path: DEMO_PATH,
            action: "click",
            demo: true,
        },
        {
            id: "demo-transmission",
            title: "La transmission",
            text: "Reste la transmission : un court compte rendu pour l'équipe, à rédiger après chaque écoute. Ouvrez-la.",
            target: ['[data-tour="demo-transmission"]'],
            path: DEMO_PATH,
            action: "click",
            demo: true,
        },
        {
            id: "demo-transmission-form",
            title: "Rédigez-la",
            text: "Remplissez les champs (écrivez ce que vous voulez, c'est un essai), choisissez au moins une catégorie, puis envoyez.",
            target: ['[data-tour="demo-transmission-form"]'],
            path: DEMO_PATH,
            action: {event: "demo-transmitted"},
            demo: true,
        },
        ...(level === "referent" ? [{
            id: "live",
            title: "Le suivi de permanence",
            text: "Pour les référent·es : la permanence en direct. Qui est là, les écoutes en attente et à qui les attribuer, les alertes. C'est votre tableau de bord pendant une soirée.",
            target: [menu("/app/live")],
            path: "/app",
            action: "next",
            inMenu: true,
        } satisfies TourStep] : []),
        {
            id: "discussions",
            title: "Les discussions",
            text: "« Discussion BE libre » et « Chat bénévoles » pour échanger entre bénévoles à tout moment, « Chat Permanence » avec celles et ceux de la permanence en cours.",
            target: [menu("/app/be"), menu("/app/benevoles"), menu("/app/chat")],
            path: "/app",
            action: "next",
            inMenu: true,
        },
        {
            id: "direct",
            title: "Les messages privés",
            text: "Écrivez en privé à un membre avec ce bouton ; depuis la conversation, vous pouvez aussi l'appeler.",
            target: ['[data-sidebar="content"] button[aria-label="Écrire à un membre"]'],
            action: "next",
            inMenu: true,
        },
        ...adminSteps(permissions),
        {
            id: "account",
            title: "Votre compte",
            text: "Votre profil, votre statut et vos paramètres : notifications, sons, double authentification. C'est là aussi que vous pourrez refaire cette visite, ou nous signaler un problème.",
            target: ['[data-sidebar="footer"]'],
            action: "next",
            inMenu: true,
        },
    ];
    if (needsTwoFactor) steps.push(twoFactor);
    steps.push({
        id: "end",
        title: "C'est parti !",
        text: "Vous connaissez l'essentiel. En cas de doute, un·e référent·e est là pour vous aider : écrivez-lui en message privé.",
        action: "next",
    });
    return steps;
}
