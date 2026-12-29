import Link from "next/link";
import {auth} from "@/lib/auth";
import {headers} from "next/headers";
import {PublicHeader} from "@/components/landing/header";
import {PublicFooter} from "@/components/landing/footer";
import {HeartHandshake} from "lucide-react";
import {constructMetadata} from "@/lib/metadata";
import {VOLUNTEER_PRIVACY_VERSION} from "@/lib/volunteer-privacy";

export const metadata = constructMetadata({
    share: "confidentialite-benevoles",
    title: "Confidentialité des bénévoles",
    description: "Comment Le Trèfle 2.0 traite les données de ses bénévoles dans Solar.",
});

const updated = new Date(`${VOLUNTEER_PRIVACY_VERSION}T12:00:00`).toLocaleDateString("fr-FR", {day: "numeric", month: "long", year: "numeric"});

/**
 * The privacy notice for volunteers: their account, documents, activity and signatures in Solar.
 * Distinct from /confidentialite, written for the people who use the listening services.
 * Volunteers accept it when they register, and again when its version changes.
 */
export default async function VolunteerPrivacyPage() {
    const session = await auth.api.getSession({headers: await headers()});

    return (
        <div className="flex min-h-screen flex-col">
            <PublicHeader session={session}/>
            <main className="flex-1 bg-muted/30">
                <section className="py-20 px-4 md:px-8">
                    <div className="max-w-4xl mx-auto text-center mb-16">
                        <div className="inline-flex p-3 rounded-2xl bg-primary/10 text-primary mb-6">
                            <HeartHandshake className="h-10 w-10" aria-hidden="true"/>
                        </div>
                        <h1 className="text-4xl md:text-6xl font-semibold tracking-tight italic mb-6">Confidentialité des bénévoles</h1>
                        <p className="text-xl text-muted-foreground max-w-2xl mx-auto">
                            Ce que l&apos;association fait de vos données de bénévole dans Solar, et vos droits.
                        </p>
                        <p className="text-sm text-muted-foreground mt-4">
                            Vous êtes une personne écoutée ou vous candidatez ? Votre politique est <Link href="/confidentialite" className="text-primary hover:underline">celle-ci</Link>.
                        </p>
                    </div>

                    <div className="max-w-4xl mx-auto prose prose-neutral dark:prose-invert">
                        <div className="bg-background border rounded-3xl p-8 md:p-12 shadow-sm">
                            <h2 className="text-2xl font-bold mb-4">1. Qui traite vos données</h2>
                            <p className="mb-6">
                                L&apos;association « Le Trèfle 2.0 » est responsable du traitement des données de ses bénévoles dans Solar,
                                son outil de coordination (site, application de bureau et application mobile). Pour toute question ou
                                demande : <a href="mailto:webmaster@letrefle.org" className="text-primary hover:underline">webmaster@letrefle.org</a>.
                            </p>

                            <h2 className="text-2xl font-bold mb-4">2. Les données que nous traitons</h2>
                            <ul className="list-disc pl-6 mb-6 space-y-2">
                                <li><strong>Votre compte</strong> : nom, pseudo, adresse e-mail, rôles, photo de profil, moyens de connexion
                                    (mot de passe chiffré, clés de sécurité, double authentification, compte Discord si vous le liez).
                                    Si vous activez la synchronisation avec Discord, Solar y lit votre pseudo, votre photo et votre
                                    bannière pour les afficher ; cette synchronisation n&apos;envoie rien de Solar à Discord, ni votre nom
                                    complet ni vos informations d&apos;adhésion.</li>
                                <li><strong>Votre adhésion</strong> : prénom, nom, date de naissance, numéro de téléphone, adresse, pièce d&apos;identité et extrait de
                                    casier judiciaire (jusqu&apos;à leur validation seulement), ainsi que leur état de vérification.</li>
                                <li><strong>Vos signatures</strong> : l&apos;acceptation de cette notice et des documents de l&apos;association
                                    (statuts, règlement intérieur…), avec la date, le nom que vous avez saisi, l&apos;adresse IP et le navigateur
                                    utilisés, comme preuve.</li>
                                <li><strong>Votre activité</strong> : les écoutes qui vous sont confiées et vos messages, vos inscriptions au
                                    planning et vos présences en permanence, la date de votre dernière connexion, les rappels qui vous ont été
                                    envoyés.</li>
                                <li><strong>Votre invitation, jusqu&apos;à votre première connexion</strong> : sa date d&apos;envoi, si l&apos;e-mail
                                    est bien arrivé, l&apos;ouverture de son lien et les rappels envoyés. Ces e-mails ne contiennent aucun pixel de
                                    suivi : nous ne savons pas si vous les avez ouverts.</li>
                                <li><strong>Vos appareils</strong> : l&apos;identifiant de notification de votre téléphone, vos préférences de
                                    notification (dont la pause des appels à renfort), et le signal que l&apos;application de bureau est ouverte.</li>
                                <li><strong>Après votre départ, le registre des anciens bénévoles</strong> : vos nom, prénom et adresse e-mail,
                                    vos dates d&apos;inscription et de suppression du compte, et vos signatures.</li>
                            </ul>

                            <h2 className="text-2xl font-bold mb-4">3. Pourquoi, et sur quelle base</h2>
                            <ul className="list-disc pl-6 mb-6 space-y-2">
                                <li><strong>Organiser l&apos;écoute</strong> (attribuer les écoutes, tenir le planning, prévenir des permanences,
                                    appeler du renfort) : l&apos;exécution de votre engagement bénévole auprès de l&apos;association.</li>
                                <li><strong>Vérifier votre adhésion</strong> (identité, casier judiciaire) : l&apos;intérêt légitime de
                                    l&apos;association à protéger les personnes écoutées, dont des mineurs.</li>
                                <li><strong>Vous aider à ouvrir votre compte</strong> (suivi de votre invitation, rappel avant l&apos;expiration de son
                                    lien) : l&apos;intérêt légitime de l&apos;association à accueillir ses nouveaux bénévoles.</li>
                                <li><strong>Garder des accès sûrs</strong> : repérer les comptes qui ne servent plus (dernière écoute, dernière
                                    connexion), vous relancer puis fermer l&apos;accès s&apos;il reste inutilisé, pour qu&apos;aucun accès oublié ne
                                    reste ouvert aux écoutes : l&apos;intérêt légitime de l&apos;association et sa responsabilité de sécurité.</li>
                                <li><strong>Suivre l&apos;engagement de l&apos;équipe</strong> : des statistiques d&apos;ensemble (nombre de bénévoles
                                    actifs, fidélisation, remplissage du planning, appels à renfort). Elles ne montrent jamais les chiffres d&apos;une
                                    personne : l&apos;intérêt légitime de l&apos;association à faire vivre son équipe.</li>
                                <li><strong>Garder la preuve de votre adhésion et de vos engagements</strong> (registre des anciens bénévoles,
                                    signatures), y compris après votre départ : l&apos;intérêt légitime de l&apos;association à pouvoir établir qui a été
                                    membre, quand, et ce qui a été accepté, notamment pour faire valoir ou défendre ses droits.</li>
                            </ul>

                            <h2 className="text-2xl font-bold mb-4">4. Qui y a accès</h2>
                            <p className="mb-4">
                                Seuls les membres de l&apos;association qui en ont besoin, selon leur rôle : par exemple, les documents
                                d&apos;adhésion ne sont visibles que par les personnes chargées des comptes, et l&apos;historique des écoutes que
                                par celles qui en ont la charge. Nous faisons appel à des prestataires techniques, qui n&apos;utilisent vos données
                                que pour nous rendre ce service :
                            </p>
                            <ul className="list-disc pl-6 mb-6 space-y-2">
                                <li>l&apos;hébergement des données, en Irlande (Microsoft Ireland Operations Limited) ;</li>
                                <li>l&apos;envoi des e-mails (Resend) ;</li>
                                <li>l&apos;envoi des notifications sur téléphone (Expo, puis Apple ou Google), qui ne contiennent jamais le
                                    contenu d&apos;une écoute ;</li>
                                <li>Discord, si vous y liez votre compte, et pour le « Chat bénévoles » quand il est relié à un salon
                                    du serveur de l&apos;association : vos messages y sont copiés sous votre pseudo, ou votre prénom si
                                    vous n&apos;en avez pas choisi (jamais votre nom complet), avec votre photo de profil, et ceux écrits sur Discord sont copiés dans Solar.</li>
                            </ul>
                            <p className="mb-6">
                                Certains de ces prestataires sont établis hors de l&apos;Union européenne ; les transferts sont alors encadrés par
                                les clauses contractuelles types de la Commission européenne.
                            </p>

                            <h2 className="text-2xl font-bold mb-4">5. Combien de temps</h2>
                            <ul className="list-disc pl-6 mb-6 space-y-2">
                                <li>Votre compte et votre activité : tant que vous êtes bénévole. Quand vous quittez l&apos;association, vous
                                    supprimez votre compte (ou un responsable le fait) : vos données personnelles, documents d&apos;identité et accès sont effacés aussitôt ; vos
                                    messages restent dans l&apos;historique des écoutes, sans votre nom, selon la durée de conservation des écoutes.</li>
                                <li>Le suivi de votre invitation : effacé après votre première connexion.</li>
                                <li>Votre pièce d&apos;identité et votre extrait de casier judiciaire : le temps de leur vérification. Chaque
                                    document est supprimé dès qu&apos;il est validé ; nous ne gardons que le fait qu&apos;il l&apos;a été, et la date.
                                    Un document remplacé est supprimé aussi.</li>
                                <li>Le registre des anciens bénévoles et vos signatures (date, nom saisi, adresse IP, navigateur, document et
                                    version signés) : pendant votre engagement, puis <strong>5 ans après votre départ</strong> (délai de
                                    prescription), comme preuve ; ils sont ensuite effacés automatiquement.</li>
                                <li>Un compte sans activité ni connexion depuis plusieurs mois peut être relancé, puis supprimé.</li>
                            </ul>

                            <h2 className="text-2xl font-bold mb-4">6. Vos droits</h2>
                            <p className="mb-6">
                                Vous pouvez accéder à vos données, les faire rectifier ou effacer, en demander la limitation ou la portabilité,
                                et vous opposer aux traitements fondés sur l&apos;intérêt légitime, en écrivant à <a href="mailto:webmaster@letrefle.org"
                                className="text-primary hover:underline">webmaster@letrefle.org</a>. Vous pouvez aussi saisir la CNIL (cnil.fr).
                                Une partie de vos données se corrige directement dans les paramètres de votre compte.
                            </p>
                            <p className="mb-6">
                                Vous pouvez supprimer votre compte vous-même, à tout moment : dans l&apos;application, Paramètres › Supprimer mon
                                compte ; sur le site, Paramètres › Sécurité. Un responsable peut aussi le faire pour vous. Le registre des
                                anciens bénévoles et vos signatures sont alors conservés 5 ans : pendant ce délai, une demande d&apos;effacement ne peut pas les viser, car ils servent à établir ou défendre
                                les droits de l&apos;association (article 17.3.e du RGPD). Vous pouvez toujours les consulter sur demande.
                            </p>

                            <h2 className="text-2xl font-bold mb-4">7. Modifications</h2>
                            <p>
                                Si nous changeons ce que nous faisons de vos données, cette notice est mise à jour et Solar vous demande de la
                                relire et de l&apos;accepter à votre prochaine visite. Version du {updated}.
                            </p>
                        </div>
                    </div>
                </section>
            </main>
            <PublicFooter/>
        </div>
    );
}
