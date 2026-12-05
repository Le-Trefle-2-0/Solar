import Link from "next/link";
import {ArrowRight, ShoppingBag} from "lucide-react";
import {Button} from "@/components/ui/button";
import type {PublicProduct} from "@/lib/shopServer";
import {ProductCard} from "@/components/shop/product-card";

/** The shop on the home page: a few articles and the way in. */
export function ShopSection({products}: {products: PublicProduct[]}) {
    return (
        <section id="boutique" className="w-full bg-muted/30 py-16 md:py-24">
            <div className="mx-auto w-full max-w-6xl px-4 md:px-8">
                <div className="mb-10 flex flex-col items-center gap-4 text-center md:flex-row md:items-end md:justify-between md:text-left">
                    <div>
                        <div className="mb-3 inline-flex rounded-2xl bg-primary/10 p-2.5 text-primary">
                            <ShoppingBag className="size-6" aria-hidden/>
                        </div>
                        <h2 className="text-3xl font-semibold italic tracking-tighter sm:text-4xl font-barlow">La boutique du Trèfle</h2>
                        <p className="mt-2 max-w-xl text-muted-foreground">
                            Portez nos couleurs : chaque achat soutient notre service d&apos;écoute gratuit et anonyme.
                        </p>
                    </div>
                    <Button asChild size="lg">
                        <Link href="/boutique">Découvrir la boutique <ArrowRight className="ml-2 size-4"/></Link>
                    </Button>
                </div>
                {products.length > 0 && (
                    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                        {products.map(p => <ProductCard key={p.id} product={p}/>)}
                    </div>
                )}
            </div>
        </section>
    );
}
