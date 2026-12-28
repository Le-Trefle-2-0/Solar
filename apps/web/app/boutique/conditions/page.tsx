import {constructMetadata} from "@/lib/metadata";
import {ShopShell} from "@/components/shop/shop-shell";

export const metadata = constructMetadata({
    share: "conditions",
    title: "Conditions de vente - Boutique",
    description: "Conditions générales de vente de la boutique du Trèfle 2.0.",
});

const sections: {title: string; text: string}[] = [
    {
        title: "Vendeur",
        text: "Les articles sont vendus par l'association Le Trèfle 2.0, 324 chemin de Goulsou, 30120 Le Vigan (RNA W30 300 5428). Les bénéfices financent les actions de l'association.",
    },
    {
        title: "Prix",
        text: "Les prix sont indiqués en euros, toutes taxes comprises. Les frais de livraison éventuels sont indiqués avant le paiement et ajoutés au total de la commande.",
    },
    {
        title: "Commande et paiement",
        text: "La commande est passée sur ce site et payée par carte bancaire sur la plateforme sécurisée HelloAsso. Elle est confirmée par e-mail une fois le paiement accepté. HelloAsso peut proposer une contribution facultative à son fonctionnement, distincte du prix des articles. Une commande non payée sous 20 minutes ne réserve plus ses articles.",
    },
    {
        title: "Livraison et retrait",
        text: "Les commandes sont expédiées à l'adresse indiquée ou remises lors d'un retrait sur place, selon le mode choisi. Les délais sont donnés à titre indicatif. En cas de colis abîmé ou incomplet, contactez-nous en indiquant la référence de la commande.",
    },
    {
        title: "Droit de rétractation",
        text: "Vous disposez de 14 jours à compter de la réception de vos articles pour exercer votre droit de rétractation, sans avoir à vous justifier. Les articles doivent être retournés neufs, dans leur emballage d'origine ; les frais de retour sont à votre charge. Le remboursement intervient au plus tard 14 jours après réception du retour, par le moyen de paiement utilisé.",
    },
    {
        title: "Données personnelles",
        text: "Les informations saisies (nom, e-mail, téléphone, adresse) servent uniquement à traiter et livrer votre commande. Elles sont accessibles aux seuls bénévoles chargés de la boutique et ne sont jamais revendues. Vous pouvez demander leur consultation ou leur suppression en nous contactant.",
    },
    {
        title: "Contact",
        text: "Pour toute question sur une commande, écrivez-nous via le formulaire de contact du site en indiquant sa référence.",
    },
];

export default function ShopTermsPage() {
    return (
        <ShopShell>
            <article className="mx-auto max-w-3xl">
                <h1 className="mb-10 text-4xl font-semibold italic tracking-tight font-barlow">Conditions de vente</h1>
                <div className="flex flex-col gap-8">
                    {sections.map(s => (
                        <section key={s.title}>
                            <h2 className="mb-2 text-xl font-semibold">{s.title}</h2>
                            <p className="leading-relaxed text-muted-foreground">{s.text}</p>
                        </section>
                    ))}
                </div>
            </article>
        </ShopShell>
    );
}
