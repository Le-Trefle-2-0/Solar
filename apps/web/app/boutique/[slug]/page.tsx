import type {Metadata} from "next";
import Link from "next/link";
import {notFound} from "next/navigation";
import {ArrowLeft} from "lucide-react";
import {constructMetadata} from "@/lib/metadata";
import {isSlug} from "@/lib/shop";
import {getPublicProduct, getShopConfig} from "@/lib/shopServer";
import {ShopShell} from "@/components/shop/shop-shell";
import {ProductView} from "@/components/shop/product-view";

export const dynamic = "force-dynamic";

type Props = {params: Promise<{slug: string}>};

export async function generateMetadata({params}: Props): Promise<Metadata> {
    const {slug} = await params;
    const product = isSlug(slug) ? await getPublicProduct(slug) : null;
    if (!product) return constructMetadata({title: "Boutique", noIndex: true});
    return constructMetadata({
        title: `${product.name} - Boutique`,
        description: product.description.slice(0, 160),
        ...(product.images[0] ? {image: `/api/boutique/images/${product.images[0].fileId}`} : {}),
    });
}

export default async function ProductPage({params}: Props) {
    const {slug} = await params;
    if (!isSlug(slug)) notFound();
    const [product, config] = await Promise.all([getPublicProduct(slug), getShopConfig()]);
    if (!product) notFound();

    return (
        <ShopShell>
            <Link href="/boutique"
                  className="mb-8 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
                <ArrowLeft className="size-4" aria-hidden/> Toute la boutique
            </Link>
            <ProductView product={product} open={config.enabled}/>
        </ShopShell>
    );
}
