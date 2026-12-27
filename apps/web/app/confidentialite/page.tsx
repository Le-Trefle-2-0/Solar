import {auth} from "@/lib/auth";
import {headers} from "next/headers";
import {PublicHeader} from "@/components/landing/header";
import {PublicFooter} from "@/components/landing/footer";
import {ShieldCheck} from "lucide-react";
import {AudienceOptOut} from "@/components/audience-optout";

import {constructMetadata} from "@/lib/metadata";
import {usesSolarApplications} from "@/lib/recruitmentWorkflow";

export const metadata = constructMetadata({
    share: "confidentialite",
    title: "Politique de Confidentialité",
    description: "Comment nous protégeons vos données et respectons votre vie privée au sein du Trèfle 2.0.",
});

export default async function ConfidentialitePage() {
    const session = await auth.api.getSession({
        headers: await headers(),
    });
    // Applications kept in Solar, or e-mailed as before (the switch in Recrutement)
    const solar = await usesSolarApplications();

    return (
        <div className="flex min-h-screen flex-col">
            <PublicHeader session={session}/>
            <main className="flex-1 bg-muted/30 relative overflow-hidden">
                <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-full -z-10 pointer-events-none">
                    <div
                        className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-primary/5 rounded-full blur-[120px]"/>
                    <div
                        className="absolute bottom-[10%] right-[-5%] w-[30%] h-[30%] bg-primary/5 rounded-full blur-[100px]"/>
                </div>

                <section className="py-20 px-4 md:px-8">
                    <div className="max-w-4xl mx-auto text-center mb-16">
                        <div className="inline-flex p-3 rounded-2xl bg-primary/10 text-primary mb-6">
                            <ShieldCheck className="h-10 w-10"/>
                        </div>
                        <h1 className="text-4xl md:text-6xl font-semibold tracking-tight italic mb-6">
                            Politique de Confidentialité
                        </h1>
                        <p className="text-xl text-muted-foreground max-w-2xl mx-auto">
                            Comment nous protégeons vos données et respectons votre vie privée.
                        </p>
                        <p className="text-sm text-muted-foreground mt-4">
                            Vous êtes bénévole ? Ce que nous faisons de vos données de bénévole est expliqué dans <a href="/confidentialite/benevoles" className="text-primary hover:underline">la notice des bénévoles</a>.
                        </p>
                    </div>

                    <div className="max-w-4xl mx-auto prose prose-neutral dark:prose-invert">
                        <div className="bg-background border rounded-3xl p-8 md:p-12 shadow-sm">
                            <h2 className="text-2xl font-bold mb-4">Article 1 : Préambule</h2>
                            <p className="mb-6">
                                Cette politique explique comment l’association « Le Trèfle 2.0 » collecte et traite les
                                données personnelles des utilisateurs de ses services d’écoute, disponibles via Discord
                                et le chat public sur son site internet. Nous nous engageons à garantir la
                                confidentialité, l’anonymat et la sécurité des échanges, conformément au RGPD.
                            </p>

                            <h2 className="text-2xl font-bold mb-4">Article 2 : Données collectées et finalités</h2>
                            <h3 className="text-xl font-semibold mb-3">2.1 Canaux de collecte</h3>
                            <p className="mb-4">Les données sont collectées via :</p>
                            <ul className="list-disc pl-6 mb-6 space-y-2">
                                <li>Discord : identifiant utilisateur et contenu des messages ;</li>
                                <li>Chat public sur le site internet : identifiants anonymes, messages, et informations
                                    techniques nécessaires au bon fonctionnement du service ;
                                </li>
                                <li>Formulaire de recrutement : coordonnées (nom, prénom, email, téléphone), parcours,
                                    motivations et autres informations demandées dans le cadre du processus de sélection
                                    ;{solar && <> puis, au fil de la candidature, les messages échangés avec l&apos;équipe de recrutement,
                                    l&apos;entretien réservé et les notes des recruteurs ;</>}
                                </li>
                                <li>Liste d'attente de recrutement : adresse email.</li>
                            </ul>

                            <h3 className="text-xl font-semibold mb-3">2.2 Types de données collectées</h3>
                            <ul className="list-disc pl-6 mb-6 space-y-2">
                                <li>Identifiants techniques anonymes pour assurer la continuité des sessions de chat ;
                                </li>
                                <li>Contenu des messages échangés pendant les sessions d’écoute ;</li>
                                <li>Métadonnées techniques (comme les informations sur le navigateur) pour résoudre
                                    d’éventuels problèmes ;
                                </li>
                                <li>Nom d’affichage (par défaut : « Utilisateur ») pour personnaliser l’expérience ;
                                </li>
                                <li>Preuve de consentement à la politique de confidentialité.</li>
                            </ul>

                            <h3 className="text-xl font-semibold mb-3">2.3 Finalités du traitement</h3>
                            <ul className="list-disc pl-6 mb-6 space-y-2">
                                <li>Fournir un service d’écoute et de soutien moral ;</li>
                                <li>Assurer le fonctionnement technique du chat en temps réel ;</li>
                                {!solar && <li>Gérer les candidatures aux postes de bénévoles ;</li>}
                                {solar && <li>Gérer les candidatures aux postes de bénévoles : les étudier, répondre à la personne,
                                    organiser son entretien et, si elle est retenue, l&apos;inviter dans Solar. Chaque
                                    candidature est conservée dans Solar et lue seulement par l&apos;équipe qui gère ce
                                    recrutement. La personne la suit avec un lien privé, envoyé à son adresse email, sans
                                    compte : elle y lit les messages de l&apos;équipe, lui répond, réserve son entretien ou
                                    retire sa candidature. L&apos;entretien se tient en appel dans Solar, par le serveur
                                    de l&apos;association, sans enregistrement ; la caméra n&apos;est allumée que si chacun
                                    choisit de l&apos;activer. Il peut aussi se tenir sur Microsoft Teams : Solar crée alors la
                                    réunion dans l&apos;agenda Microsoft 365 de l&apos;association, avec la date et l&apos;intitulé du
                                    recrutement seulement (ni le nom ni l&apos;adresse de la personne), et envoie lui-même le lien ;
                                    en rejoignant la réunion, la personne utilise le service de Microsoft, selon ses propres
                                    conditions ;</li>}
                                <li>Notifier les personnes intéressées de la réouverture d'un recrutement via la liste
                                    d'attente ;
                                </li>
                                <li>Réaliser des analyses statistiques anonymisées (nombre de sessions, durée moyenne,
                                    etc.) ;
                                </li>
                                <li>Mesurer l’audience du site public pour l’améliorer : pages consultées, provenance
                                    des visites, parcours de navigation et types d’appareils (voir la
                                    rubrique « Mesure d’audience » ci-dessous).
                                </li>
                            </ul>

                            <h3 className="text-xl font-semibold mb-3">2.4 Base légale</h3>
                            <p className="mb-4">Le traitement des données repose sur :</p>
                            <ul className="list-disc pl-6 mb-6 space-y-2">
                                <li>Le consentement de l’utilisateur, recueilli avant le début du chat ;</li>
                                <li>L’intérêt légitime de l’association pour garantir la sécurité et la qualité des
                                    échanges, et pour mesurer l’audience de son site dans les conditions où la CNIL
                                    dispense cette mesure de consentement.
                                </li>
                            </ul>

                            <h3 className="text-xl font-semibold mb-3">2.5 Durée de conservation</h3>
                            <ul className="list-disc pl-6 mb-8 space-y-2">
                                <li>Les transcriptions des messages sont conservées 1 an ;</li>
                                {solar ? (
                                    <li>Les candidatures aux recrutements, avec leurs messages, leur entretien et les notes des
                                        recruteurs, sont conservées pendant toute la durée du processus de sélection et
                                        effacées automatiquement 2 ans après le dernier contact avec la personne ;
                                    </li>
                                ) : (
                                    <li>Les candidatures aux recrutements sont conservées pendant toute la durée du
                                        processus de sélection et jusqu&apos;à 2 ans après le dernier contact ;
                                    </li>
                                )}
                                <li>Les adresses emails de la liste d'attente de recrutement sont supprimées
                                    immédiatement après l'envoi de la notification de réouverture ;
                                </li>
                                <li>Les identifiants anonymes sont conservées 2 ans sous forme hachée ;</li>
                                <li>Les données de mesure d’audience du site sont effacées 25 mois après la visite ;</li>
                                <li>Les données techniques temporaires (comme les cookies de session) sont supprimées
                                    après 24 heures ;
                                </li>
                                <li>Les données stockées localement sur l’appareil de l’utilisateur (comme le nom
                                    d’affichage ou le consentement) le restent jusqu’à ce que l’utilisateur les
                                    supprime.
                                </li>
                            </ul>

                            <h2 id="cookies" className="text-2xl font-bold mb-4 scroll-mt-24">Article 3 : Cookies et technologies similaires</h2>
                            <p className="mb-4">Le chat public utilise des cookies strictement nécessaires pour :</p>
                            <ul className="list-disc pl-6 mb-6 space-y-2">
                                <li>Maintenir la connexion sécurisée entre l’utilisateur et le service ;</li>
                                <li>Garantir la continuité de la session pendant 24 heures.</li>
                            </ul>
                            <p className="mb-6">
                                Ces cookies sont sécurisés et ne permettent pas d’identifier personnellement
                                l’utilisateur. Ils ne demandent pas de consentement.
                            </p>

                            <h3 id="audience" className="text-xl font-semibold mb-3 scroll-mt-24">Mesure d’audience du site</h3>
                            <p className="mb-4">
                                L’association mesure elle-même la fréquentation de son site public, avec son propre outil
                                hébergé avec le reste du service : aucune donnée n’est transmise à une autre entreprise.
                                Elle s’en sert uniquement pour savoir quelles pages sont lues, comment le site est trouvé
                                et où l’améliorer, sous forme de statistiques d’ensemble consultées par quelques membres
                                habilités de l’association.
                            </p>
                            <ul className="list-disc pl-6 mb-6 space-y-2">
                                <li>
                                    <strong>Où :</strong> seulement sur les pages publiques du site, jamais dans l’espace
                                    bénévole (Solar), les pages de connexion, les appels ni le contenu du chat d’écoute.
                                    Les membres connectés à Solar ne sont pas comptés, et une visite qui se termine par
                                    une connexion à Solar est effacée, toutes ses pages avec elle.
                                </li>
                                <li>
                                    <strong>Ce qui est enregistré :</strong> les pages consultées pendant une visite (leur
                                    adresse sans paramètres), leur ordre et le temps passé à l’écran ; le nom du site qui a
                                    mené au nôtre (par exemple un moteur de recherche ou un réseau social, sans la page ni
                                    la recherche) et les paramètres de campagne d’un lien (utm_source, utm_medium,
                                    utm_campaign) ; le type d’appareil, le navigateur et le système ; le pays déduit du
                                    fuseau horaire du navigateur (et non de l’adresse IP : un visiteur à l’étranger dont l’appareil est réglé sur l’heure de Paris compte en France) et sa langue.
                                </li>
                                <li>
                                    <strong>Ce qui ne l’est jamais :</strong> aucun cookie n’est déposé ; l’adresse IP
                                    n’est pas enregistrée (elle sert seulement, le temps de la requête, à limiter les abus) ;
                                    aucun nom, compte, adresse e-mail ni contenu de formulaire ; aucun suivi d’un site à
                                    l’autre ni d’une visite à l’autre.
                                </li>
                                <li>
                                    <strong>Comment une visite est reconnue :</strong> un identifiant aléatoire est gardé
                                    dans l’onglet du navigateur (« sessionStorage ») le temps de la visite. Il est oublié à
                                    la fermeture de l’onglet et renouvelé après 30 minutes sans activité : il ne permet pas
                                    de vous reconnaître lors d’une visite suivante.
                                </li>
                                <li>
                                    <strong>Durée de conservation :</strong> 25 mois, puis effacement automatique : de quoi comparer un mois avec le même mois des deux années précédentes.
                                </li>
                                <li>
                                    <strong>Votre choix :</strong> cette mesure respecte les conditions dans lesquelles la
                                    CNIL la dispense de consentement. Vous pouvez néanmoins vous y opposer à tout moment
                                    avec le bouton ci-dessous. Si votre navigateur envoie le signal « Global Privacy
                                    Control » ou « Do Not Track », vos visites ne sont pas comptées.
                                </li>
                            </ul>
                            <AudienceOptOut/>

                            <h3 className="text-xl font-semibold mb-3">Balise Google Ads</h3>
                            <p className="mb-4">
                                L’association diffuse des annonces sur Google. Pour mesurer leur efficacité pour les dons,
                                le recrutement de bénévoles et l’arrivée sur notre serveur Discord, les pages publiques
                                chargent la balise Google Ads. Elle ne dépose et ne lit de cookie que si vous l’acceptez
                                dans le bandeau « Cookies de mesure ».
                            </p>
                            <ul className="list-disc pl-6 mb-6 space-y-2">
                                <li>
                                    <strong>Ce qui est mesuré :</strong> quatre événements, un don confirmé par
                                    HelloAsso (avec son montant et le numéro de la commande), une candidature bénévole
                                    envoyée, une inscription à la liste d’attente d’un recrutement et un clic sur un
                                    lien d’invitation à notre serveur Discord, ainsi que les pages publiques consultées (leur
                                    adresse sans paramètres, sauf l’identifiant de clic d’une annonce Google : « gclid »,
                                    « gbraid » ou « wbraid »).
                                </li>
                                <li>
                                    <strong>Ce qui n’est jamais transmis :</strong> aucune donnée de conversation
                                    (la balise n’est pas utilisée dans le chat d’écoute), aucun contenu de formulaire, ni
                                    nom, ni adresse e-mail, ni numéro de téléphone. La personnalisation des annonces
                                    (remarketing) est désactivée.
                                </li>
                                <li>
                                    <strong>Destinataire :</strong> Google Ireland Limited, Gordon House, Barrow Street,
                                    Dublin 4, Irlande, qui dépose ses propres cookies (par exemple « _gcl_au ») selon sa
                                    politique de confidentialité.
                                </li>
                                <li>
                                    <strong>Où :</strong> seulement sur les pages publiques du site, jamais dans l’espace
                                    bénévole (Solar), les pages de connexion ni le chat.
                                </li>
                                <li>
                                    <strong>Votre choix :</strong> « Accepter » et « Refuser » ont le même poids, et refuser
                                    n’empêche d’utiliser aucune partie du site. Le choix est conservé dans votre navigateur
                                    pendant 6 mois au plus, puis vous est demandé à nouveau.
                                </li>
                                <li>
                                    <strong>Sans votre accord :</strong> des signaux techniques anonymes, sans cookie, sont
                                    tout de même envoyés à Google Ads pour mesurer les campagnes (le mode de consentement
                                    « avancé » de Google) : la page vue ou l’événement, l’heure, le type de navigateur et
                                    l’indication que vous n’avez pas consenti. Google ne les rattache à aucun cookie ni
                                    identifiant publicitaire, et s’en sert seulement pour estimer, de façon globale, le
                                    nombre de conversions dues aux annonces.
                                </li>
                                <li>
                                    <strong>Retirer votre consentement :</strong> à tout moment, avec le lien « Gérer les
                                    cookies » en bas de chaque page publique. La balise cesse alors d’utiliser des cookies,
                                    les cookies Google présents sur notre site sont effacés et seuls les signaux anonymes
                                    décrits ci-dessus continuent d’être envoyés.
                                </li>
                            </ul>
                            <p className="mb-8">
                                Dès que la fenêtre de chat est ouverte, la balise est coupée jusqu’au prochain chargement
                                de la page : plus rien n’est envoyé à Google, pas même ces signaux anonymes.
                            </p>

                            <h2 className="text-2xl font-bold mb-4">Article 4 : Sécurité et hébergement</h2>
                            <ul className="list-disc pl-6 mb-8 space-y-2">
                                <li>Les échanges sont chiffrés (HTTPS/WSS) ;</li>
                                <li>Les identifiants sont hachés après la clôture de la session pour empêcher toute
                                    ré-identification ;
                                </li>
                                <li>Les données sont hébergées en Irlande, par Microsoft Ireland Operations Limited,
                                    dans le respect des normes européennes de protection des données ;
                                </li>
                                <li>L’accès aux données est restreint aux membres autorisés de l’association.</li>
                            </ul>

                            <h2 className="text-2xl font-bold mb-4">Article 5 : Droits des utilisateurs</h2>
                            <p className="mb-6">
                                Chaque utilisateur peut exercer ses droits (accès, rectification, effacement,
                                opposition, etc.) en contactant <a href="mailto:webmaster@letrefle.org"
                                                                   className="text-primary hover:underline">webmaster@letrefle.org</a>.
                                Pour faciliter le traitement de la demande, il est possible de préciser :
                            </p>
                            <ul className="list-disc pl-6 mb-8 space-y-2">
                                <li>Son identifiant Discord (si applicable) ;</li>
                                <li>Ou l’identifiant de session utilisé sur le site.</li>
                            </ul>

                            <h2 className="text-2xl font-bold mb-4">Article 6 : Utilisateurs mineurs</h2>
                            <p className="mb-8">
                                Les mineurs peuvent utiliser le service sans consentement parental, afin de préserver
                                leur anonymat et leur liberté de parole. Le traitement de leurs données repose sur la
                                protection de leurs intérêts vitaux.
                            </p>

                            <h2 className="text-2xl font-bold mb-4">Article 7 : Modification de la politique</h2>
                            <p className="">
                                Toute modification significative sera portée à la connaissance des utilisateurs via une
                                annonce sur le site et dans l’application.<br/>
                                La présente politique, éditée le 1er mars 2025, a été mise à jour le 21 décembre 2026.
                            </p>
                        </div>
                    </div>
                </section>
            </main>
            <PublicFooter/>
        </div>
    );
}
