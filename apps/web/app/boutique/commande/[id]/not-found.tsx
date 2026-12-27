import Link from "next/link";
import {ErrorView} from "@/components/errors/error-view";
import {ShopShell} from "@/components/shop/shop-shell";
import {Button} from "@/components/ui/button";

export default function OrderNotFound() {
    return (
        <ShopShell>
            <ErrorView state="missing" title="Nous ne trouvons pas cette commande" className="px-0"
                       actions={<Button asChild size="lg" variant="outline"><Link href="/boutique">Retour à la boutique</Link></Button>}>
                <p>
                    Le lien est incomplet. Ouvrez celui de votre e-mail de confirmation en entier : il contient la
                    clé qui protège vos coordonnées.
                </p>
            </ErrorView>
        </ShopShell>
    );
}
