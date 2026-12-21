import {createAccessControl} from "better-auth/plugins/access";
import {adminAc, defaultStatements} from "better-auth/plugins/admin/access";

export const statement = {
    ...defaultStatements,
    tickets: ['open', 'close', 'read_all', 'attribute', 'launch_voice', 'send_message_all', 'send_message', 'transmission', 'reveal_identity', 'spectate', 'voice_support'],
    management: ['manage_accounts', 'ticket_history', 'view_transmission', 'view_stats', 'view_team_load', 'view_audience'],
    permanence: ['open', 'close', 'register', 'unregister', 'unregister_other_all', 'unregister_other_user', 'register_other_all', 'register_other_user'],
    messages: ['manage', 'delete'],
    newsletters: ['manage'],
    users: ['read_all'],
    roles: ['manage'],
    settings: ['manage'],
    recruitments: ['manage', 'review'],
    shop: ['manage'],
    finance: ['manage'],
    system: ['debug'],
    admin: ['sudo']
} as const;

export interface PermissionInfo {
    id: string;
    label: string;
    description: string;
    category: string;
}

export const PERMISSION_METADATA: Record<string, PermissionInfo> = {
    // Tickets
    'tickets.open': {
        id: 'tickets.open',
        label: 'Ouvrir des écoutes',
        description: 'Permet de créer de nouvelles écoutes',
        category: 'Écoutes'
    },
    'tickets.close': {
        id: 'tickets.close',
        label: 'Fermer des écoutes',
        description: 'Permet de clôturer une session d\'écoute terminée',
        category: 'Écoutes'
    },
    'tickets.read_all': {
        id: 'tickets.read_all',
        label: 'Voir toutes les écoutes',
        description: 'Accès en lecture à l\'ensemble des écoutes de l\'association',
        category: 'Écoutes'
    },
    'tickets.attribute': {
        id: 'tickets.attribute',
        label: 'Attribuer des écoutes',
        description: 'Permet d\'assigner une écoute à un bénévole',
        category: 'Écoutes'
    },
    'tickets.launch_voice': {
        id: 'tickets.launch_voice',
        label: 'Lancer des appels voix',
        description: 'Permet de passer une écoute en vocal et de rejoindre l\'appel',
        category: 'Écoutes'
    },
    'tickets.send_message_all': {
        id: 'tickets.send_message_all',
        label: 'Envoyer messages à tous',
        description: 'Permet d\'écrire dans toutes les écoutes',
        category: 'Écoutes'
    },
    'tickets.send_message': {
        id: 'tickets.send_message',
        label: 'Envoyer des messages',
        description: 'Permet d\'écrire dans une écoute',
        category: 'Écoutes'
    },
    'tickets.transmission': {
        id: 'tickets.transmission',
        label: 'Faire des transmissions',
        description: 'Permet de rédiger le compte-rendu final de l\'écoute',
        category: 'Écoutes'
    },
    'tickets.reveal_identity': {
        id: 'tickets.reveal_identity',
        label: "Révéler l'identifiant Discord",
        description: "En cas d'urgence, permet de voir l'identifiant Discord de la personne pendant l'écoute ; c'est noté dans la transcription",
        category: 'Écoutes'
    },
    'tickets.spectate': {
        id: 'tickets.spectate',
        label: 'Observer des écoutes',
        description: "Pour les bénévoles en formation : permet de demander, depuis le salon de la permanence, à suivre en lecture seule une écoute en cours ; un référent valide la demande",
        category: 'Écoutes'
    },
    'tickets.voice_support': {
        id: 'tickets.voice_support',
        label: 'Soutenir les écoutes vocales',
        description: "Quand le bénévole d'une écoute vocale demande du soutien, permet de rejoindre l'appel en écoute silencieuse, micro coupé, à tout moment ; les référents de service le peuvent pendant leur permanence",
        category: 'Écoutes'
    },

    // Management
    'management.manage_accounts': {
        id: 'management.manage_accounts',
        label: 'Gérer les comptes',
        description: 'Permet d\'inviter, de modifier, de réinitialiser les mots de passe et de révoquer l\'accès des membres',
        category: 'Gestion'
    },
    'management.ticket_history': {
        id: 'management.ticket_history',
        label: 'Historique des écoutes',
        description: 'Ouvre l\'historique des écoutes : seulement celles qu\'on a menées ou encadrées (responsable de permanence), sauf pour le propriétaire',
        category: 'Gestion'
    },
    'management.view_transmission': {
        id: 'management.view_transmission',
        label: 'Voir les transmissions',
        description: 'Permet de consulter les comptes-rendus d\'écoute',
        category: 'Gestion'
    },
    'management.view_stats': {
        id: 'management.view_stats',
        label: 'Voir les statistiques',
        description: 'Accès au tableau de bord d\'activité et indicateurs',
        category: 'Gestion'
    },
    'management.view_audience': {
        id: 'management.view_audience',
        label: "Voir l'audience du site",
        description: 'Statistiques de visite du site public : pages, provenance, parcours, appareils. Aucune donnée personnelle',
        category: 'Gestion'
    },
    'management.view_team_load': {
        id: 'management.view_team_load',
        label: 'Voir la charge des équipes',
        description: 'Chiffres agrégés pour repérer la surcharge des bénévoles : aucun nom, aucun classement',
        category: 'Gestion'
    },

    'users.read_all': {
        id: 'users.read_all',
        label: 'Consulter tous les profils',
        description: 'Permet de consulter le profil public de n\'importe quel membre',
        category: 'Gestion'
    },

    // Permanence
    'permanence.open': {
        id: 'permanence.open',
        label: 'Ouvrir la permanence',
        description: 'Permet d\'activer la réception de nouvelles écoutes',
        category: 'Permanence'
    },
    'permanence.close': {
        id: 'permanence.close',
        label: 'Fermer la permanence',
        description: 'Permet de désactiver le widget de contact',
        category: 'Permanence'
    },
    'permanence.register': {
        id: 'permanence.register',
        label: 'S\'inscrire au planning',
        description: 'Permet de se positionner sur un créneau de garde',
        category: 'Permanence'
    },
    'permanence.unregister': {
        id: 'permanence.unregister',
        label: 'Se désinscrire du planning',
        description: 'Permet de retirer sa présence d\'un créneau',
        category: 'Permanence'
    },
    'permanence.unregister_other_all': {
        id: 'permanence.unregister_other_all',
        label: 'Désinscrire n\'importe qui',
        description: 'Permet de retirer n\'importe quel membre du planning',
        category: 'Permanence'
    },
    'permanence.unregister_other_user': {
        id: 'permanence.unregister_other_user',
        label: 'Désinscrire d\'autres utilisateurs',
        description: 'Permet de gérer les inscriptions des pairs',
        category: 'Permanence'
    },
    'permanence.register_other_all': {
        id: 'permanence.register_other_all',
        label: 'Inscrire n\'importe qui',
        description: 'Permet d\'ajouter n\'importe quel membre au planning',
        category: 'Permanence'
    },
    'permanence.register_other_user': {
        id: 'permanence.register_other_user',
        label: 'Inscrire d\'autres utilisateurs',
        description: 'Permet d\'aider les pairs à s\'inscrire',
        category: 'Permanence'
    },

    // Communication
    'messages.manage': {
        id: 'messages.manage',
        label: 'Gérer les messages système',
        description: 'Configuration des messages automatiques et d\'accueil',
        category: 'Communication'
    },
    'messages.delete': {
        id: 'messages.delete',
        label: 'Supprimer les messages',
        description: "Supprimer n'importe quel message d'un salon que l'on peut lire, comme un modérateur. N'ouvre aucune écoute ni conversation privée : seulement celles que l'on voit déjà. Ne permet pas de modifier un message.",
        category: 'Communication'
    },
    'messages.purge_channel': {
        id: 'messages.purge_channel',
        label: 'Vider un salon de discussion',
        description: "Supprimer d'un coup tous les messages d'un salon ouvert à tous (chat bénévoles, salon d'une permanence). Jamais une écoute ni un message privé.",
        category: 'Communication'
    },
    'newsletters.manage': {
        id: 'newsletters.manage',
        label: 'Gérer les newsletters',
        description: 'Création et envoi de communications aux bénéficiaires',
        category: 'Communication'
    },

    // Administration
    'roles.manage': {
        id: 'roles.manage',
        label: 'Gérer les rôles',
        description: "Créer, renommer, réordonner et supprimer les rôles placés sous son propre rôle le plus haut, et les attribuer aux membres. Ne permet de donner que des permissions que l'on possède.",
        category: 'Administration'
    },
    'settings.manage': {
        id: 'settings.manage',
        label: 'Gérer les paramètres',
        description: "Accès aux paramètres de l'application et à la page équipe du site",
        category: 'Administration'
    },
    'recruitments.manage': {
        id: 'recruitments.manage',
        label: 'Gérer les recrutements',
        description: "Publier et configurer les recrutements (annonce, formulaire, étapes, recruteurs), et traiter toutes leurs candidatures",
        category: 'Administration'
    },
    'recruitments.review': {
        id: 'recruitments.review',
        label: 'Traiter les candidatures',
        description: "Lire et faire avancer les candidatures des recrutements dont on est recruteur·rice (choisi dans chaque recrutement), et y laisser des notes",
        category: 'Administration'
    },
    'shop.manage': {
        id: 'shop.manage',
        label: 'Gérer la boutique',
        description: "Articles, photos, stock et réglages de la boutique du site ; commandes des acheteurs avec leurs coordonnées",
        category: 'Administration'
    },
    'finance.manage': {
        id: 'finance.manage',
        label: 'Gérer les dons, factures et reçus fiscaux',
        description: "Liste des dons avec les coordonnées des donateurs, factures de la boutique et reçus fiscaux : les consulter, les émettre, les annuler, et régler leur contenu",
        category: 'Administration'
    },
    'system.debug': {
        id: 'system.debug',
        label: 'Consulter les journaux et le diagnostic',
        description: "Journaux des services (avec adresses IP et identifiants techniques), état des services et outils de diagnostic : pour les administrateurs système",
        category: 'Administration'
    },
    'admin.sudo': {
        id: 'admin.sudo',
        label: 'Super-administrateur (Sudo)',
        description: 'Donne toutes les permissions. Reste soumis à la hiérarchie des rôles.',
        category: 'Administration'
    },
};

/**
 * Default role of members without any other role: no permission. Never shown in role lists,
 * pickers or badges; choosing no role stores it.
 */
export const DEFAULT_ROLE = "none";

/** Every permission a role can hold (Better Auth's own user/session statements are not role permissions). */
export const ALL_PERMISSIONS = Object.keys(PERMISSION_METADATA);

export const ac = createAccessControl(statement);

/**
 * Enhanced permission check that honors admin.sudo
 */
export function hasPermission(userPermissions: string[], permission: string): boolean {
    if (userPermissions.includes('admin.sudo')) return true;
    return userPermissions.includes(permission);
}

/**
 * Role with no permission. Better Auth falls back to the default role when a
 * user's role is empty, so the default must not grant anything.
 */
export const none = ac.newRole({tickets: []});

export const newsletterManager = ac.newRole({
    newsletters: ['manage']
});

export const training = ac.newRole({
    tickets: ['close', 'read_all', 'send_message', 'transmission'],
    management: ['view_transmission', 'view_stats'],
    permanence: ['register', 'unregister']
});

export const volunteer = ac.newRole({
    tickets: ['close', 'launch_voice', 'send_message', 'transmission'],
    management: ['view_stats'],
    permanence: ['register', 'unregister']
});

export const manager = ac.newRole({
    tickets: ['close', 'read_all', 'attribute', 'launch_voice', 'send_message_all'],
    management: ['manage_accounts', 'ticket_history', 'view_transmission', 'view_stats'],
    permanence: ['open', 'close', 'register', 'unregister', 'register_other_user', 'unregister_other_user'],
    messages: ['manage'],
    users: ['read_all']
});

export const bot = ac.newRole({
    tickets: ['open', 'close', 'read_all', 'send_message_all']
});

export const admin = ac.newRole({
    ...adminAc.statements,
    tickets: ['open', 'close', 'read_all', 'attribute', 'launch_voice', 'send_message_all', 'send_message', 'transmission', 'reveal_identity', 'spectate', 'voice_support'],
    management: ['manage_accounts', 'ticket_history', 'view_transmission', 'view_stats', 'view_team_load', 'view_audience'],
    permanence: ['open', 'close', 'register', 'unregister', 'unregister_other_all', 'unregister_other_user', 'register_other_all', 'register_other_user'],
    messages: ['manage', 'delete'],
    users: ['read_all'],
    roles: ['manage'],
    settings: ['manage'],
    recruitments: ['manage', 'review'],
    shop: ['manage'],
    finance: ['manage'],
    system: ['debug'],
    admin: ['sudo']
});
