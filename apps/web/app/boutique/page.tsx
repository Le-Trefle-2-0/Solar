import {ShoppingBag} from "lucide-react";
import {constructMetadata} from "@/lib/metadata";
import {getPublicProducts, getShopConfig} from "@/lib/shopServer";
import {ShopShell} from "@/components/shop/shop-shell";
import {ProductCard} from "@/components/shop/product-card";

export const dynamic = "force-dynamic";

export const metadata = constructMetadata({
    share: "boutique",
    title: "Boutique",
    description: "La boutique du Trèfle 2.0 : chaque achat soutient notre service d'écoute gratuit et anonyme.",
});

export default async function ShopPage() {
    const config = await getShopConfig();
    const products = config.enabled ? await getPublicProducts() : [];

    return (
        <ShopShell>
            <div className="mb-12 text-center">
                <div className="mb-4 inline-flex rounded-2xl bg-primary/10 p-3 text-primary">
                    <ShoppingBag className="size-8" aria-hidden/>
                </div>
                <h1 className="mb-4 text-4xl font-semibold italic tracking-tighter sm:text-5xl font-barlow">
                    La boutique du Trèfle
                </h1>
                <p className="mx-auto max-w-2xl text-lg text-muted-foreground">
                    Chaque achat soutient notre service d&apos;écoute, gratuit et anonyme.
                </p>
                {config.enabled && config.notice && (
                    <p className="mx-auto mt-6 max-w-2xl whitespace-pre-line rounded-xl border bg-background p-4 text-sm">
                        {config.notice}
                    </p>
                )}
            </div>

            {!config.enabled ? (
                <p className="text-center text-muted-foreground">La boutique est fermée pour le moment : revenez bientôt !</p>
            ) : products.length === 0 ? (
                <p className="text-center text-muted-foreground">Aucun article en vente pour le moment.</p>
            ) : (
                <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {products.map(p => <ProductCard key={p.id} product={p}/>)}
                </div>
            )}
        </ShopShell>
    );
}
