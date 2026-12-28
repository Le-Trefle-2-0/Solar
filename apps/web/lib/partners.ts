/** The association's partners: their pages (/partner/…) and the previews of the links to them */

export interface Partner {
    name: string;
    /** Under public/ */
    logo: string;
    description: string;
    website: string;
    principle: string;
    benefits: string[];
    counterparts: string[];
}

export const PARTNERS: Readonly<Record<string, Partner>> = {
    "academie-montpellier": {
        name: "Académie de Montpellier",
        logo: "/partners/Ac_Montpellier.png",
        description: "L'Académie de Montpellier soutient financièrement nos activités par le Fonds pour le Développement de la Vie Associative (FDVA2).",
        website: "https://www.ac-montpellier.fr/",
        principle: "Cette subvention nous permet de financer le fonctionnement global de notre association",
        benefits: [
            "500€ de subvention en 2023",
            "1500€ de subvention en 2025"
        ],
        counterparts: [
            "Mise en avant de leur soutien"
        ]
    },
    "discord": {
        name: "Discord",
        logo: "/partners/Discord.png",
        description: "Discord est la plateforme technique sur laquelle repose notre organisation et notre service d'écoute",
        website: "https://discord.com/",
        principle: "Discord nous fournit les outils nécessaires pour créer un environnement d'échange et de chat en temps réel, essentiel à notre fonctionnement interne.",
        benefits: [
            "Infrastructure de communication robuste et gratuite.",
            "Possibilité de développer des outils sur mesure (bots) pour l'anonymisation.",
            "Plateforme familière pour les jeunes (15-25 ans).",
            "Mise en avant de nos services et de notre sérieux par le programme Partenaires"
        ],
        counterparts: []
    },
    "education-nationale": {
        name: "Éducation Nationale",
        logo: "/partners/Educ_Nat.png",
        description: "L'Éducation Nationale soutient financièrement nos activités par le Fonds pour le Développement de la Vie Associative (FDVA2).",
        website: "https://education.gouv.fr/",
        principle: "Cette subvention nous permet de financer le fonctionnement global de notre association",
        benefits: [
            "500€ de subvention en 2023",
            "1500€ de subvention en 2025"
        ],
        counterparts: [
            "Mise en avant de leur soutien"
        ]
    },
    "microsoft-365": {
        name: "Microsoft 365",
        logo: "/partners/Microsoft_365.png",
        description: "Microsoft nous accompagne dans notre transformation numérique et la gestion administrative de l'association.",
        website: "https://www.microsoft.com/fr-fr/microsoft-365",
        principle: "Utilisation de la suite collaborative pour coordonner nos équipes de bénévoles et gérer nos projets au quotidien.",
        benefits: [
            "Accès aux outils professionnels (Teams, SharePoint, Office) via le programme pour associations.",
            "Sécurisation des documents internes et des données administratives.",
        ],
        counterparts: []
    },
    "microsoft-azure": {
        name: "Microsoft Azure",
        logo: "/partners/Microsoft_Azure.png",
        description: "Microsoft Azure héberge nos services web et nos bases de données de manière sécurisée.",
        website: "https://azure.microsoft.com/",
        principle: "Externalisation de notre infrastructure serveur sur un cloud sécurisé et performant.",
        benefits: [
            "Crédits cloud offerts via le programme de mécénat de Microsoft.",
            "Haute disponibilité de notre site vitrine et de nos API.",
            "Conformité RGPD facilitée par les certifications de l'hébergeur."
        ],
        counterparts: []
    }
};
