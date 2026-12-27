import Link from "next/link";
import {ErrorView} from "@/components/errors/error-view";
import {ShopShell} from "@/components/shop/shop-shell";
import {Button} from "@/components/ui/button";

export default function ProductNotFound() {
    return (
        <ShopShell>
            <ErrorView state="missing" title="Cet article n'est plus dans la boutique" className="px-0"
                       actions={<Button asChild size="lg"><Link href="/boutique">Voir les articles</Link></Button>}>
                <p>Il a été retiré, ou l&apos;adresse est incomplète.</p>
            </ErrorView>
        </ShopShell>
    );
}
