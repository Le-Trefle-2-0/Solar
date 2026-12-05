import Link from "next/link";
import {formatPrice} from "@/lib/shop";
import type {PublicProduct} from "@/lib/shopServer";
import {ProductImage} from "./product-image";

export function priceLabel(product: Pick<PublicProduct, "variants">): string {
    const prices = product.variants.map(v => v.priceCents);
    const min = Math.min(...prices);
    return prices.some(p => p !== min) ? `À partir de ${formatPrice(min)}` : formatPrice(min);
}

export const soldOut = (product: Pick<PublicProduct, "variants">) =>
    product.variants.every(v => v.available !== null && v.available <= 0);

export function ProductCard({product}: {product: PublicProduct}) {
    const out = soldOut(product);
    return (
        <Link href={`/boutique/${product.slug}`}
              className="group flex flex-col overflow-hidden rounded-2xl border bg-card shadow-sm transition hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <div className="relative aspect-square overflow-hidden">
                <ProductImage fileId={product.images[0]?.fileId} alt={product.images[0]?.alt ?? product.name}
                              className="h-full w-full transition duration-500 group-hover:scale-105"/>
                {out && (
                    <span className="absolute left-3 top-3 rounded-full bg-background/90 px-3 py-1 text-xs font-semibold">
                        Épuisé
                    </span>
                )}
            </div>
            <div className="flex flex-1 flex-col gap-1 p-4">
                <h3 className="font-semibold leading-tight">{product.name}</h3>
                <p className="text-sm text-muted-foreground">{priceLabel(product)}</p>
            </div>
        </Link>
    );
}
