"use client";

import {useState} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {toast} from "sonner";
import {Check, Minus, Plus, ShoppingBag} from "lucide-react";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {formatPrice, MAX_QUANTITY_PER_LINE} from "@/lib/shop";
import {addToCart, useCart} from "@/lib/shop-cart";
import type {PublicProduct} from "@/lib/shopServer";
import {ProductImage} from "./product-image";

export function ProductView({product, open}: {product: PublicProduct; open: boolean}) {
    const cart = useCart();
    const router = useRouter();
    const firstAvailable = product.variants.find(v => v.available === null || v.available > 0) ?? product.variants[0];
    const [variantId, setVariantId] = useState(firstAvailable.id);
    const [quantity, setQuantity] = useState(1);
    const [imageAt, setImageAt] = useState(0);

    const variant = product.variants.find(v => v.id === variantId) ?? firstAvailable;
    const inCart = cart.find(i => i.variantId === variant.id)?.quantity ?? 0;
    const max = Math.min(MAX_QUANTITY_PER_LINE, variant.available ?? MAX_QUANTITY_PER_LINE) - inCart;
    const out = variant.available !== null && variant.available <= 0;
    const hasChoice = product.variants.length > 1 || !!product.variants[0]?.name;
    const image = product.images[imageAt] ?? product.images[0];

    const add = () => {
        if (quantity > max) return;
        addToCart({
            variantId: variant.id,
            slug: product.slug,
            productName: product.name,
            variantName: variant.name,
            priceCents: variant.priceCents,
            imageFileId: product.images[0]?.fileId ?? null,
        }, quantity);
        setQuantity(1);
        toast.success("Ajouté au panier", {
            action: {label: "Voir le panier", onClick: () => router.push("/boutique/panier")},
        });
    };

    return (
        <div className="grid gap-10 lg:grid-cols-2 lg:gap-16">
            <div className="flex flex-col gap-3">
                <div className="aspect-square overflow-hidden rounded-2xl border">
                    <ProductImage fileId={image?.fileId} alt={image?.alt ?? product.name} className="h-full w-full" eager/>
                </div>
                {product.images.length > 1 && (
                    <div className="grid grid-cols-5 gap-2" role="list" aria-label="Photos">
                        {product.images.map((img, i) => (
                            <button key={img.fileId} type="button" role="listitem" onClick={() => setImageAt(i)}
                                    aria-label={`Photo ${i + 1}`} aria-current={i === imageAt}
                                    className={cn("aspect-square overflow-hidden rounded-lg border-2 transition",
                                        i === imageAt ? "border-primary" : "border-transparent opacity-70 hover:opacity-100")}>
                                <ProductImage fileId={img.fileId} alt="" className="h-full w-full"/>
                            </button>
                        ))}
                    </div>
                )}
            </div>

            <div className="flex flex-col gap-6">
                <div>
                    <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl font-barlow">{product.name}</h1>
                    <p className="mt-2 text-2xl font-semibold text-primary">{formatPrice(variant.priceCents)}</p>
                </div>

                {hasChoice && (
                    <fieldset>
                        <legend className="mb-2 text-sm font-medium">Choix</legend>
                        <div className="flex flex-wrap gap-2">
                            {product.variants.map(v => {
                                const vOut = v.available !== null && v.available <= 0;
                                return (
                                    <button key={v.id} type="button" onClick={() => {
                                        setVariantId(v.id);
                                        setQuantity(1);
                                    }}
                                            aria-pressed={v.id === variant.id}
                                            className={cn("min-w-12 rounded-lg border px-4 py-2 text-sm font-medium transition",
                                                v.id === variant.id ? "border-primary bg-primary/10 text-foreground" : "hover:bg-muted",
                                                vOut && "text-muted-foreground line-through")}>
                                        {v.name || "Unique"}
                                    </button>
                                );
                            })}
                        </div>
                    </fieldset>
                )}

                {!open ? (
                    <p className="rounded-xl bg-muted p-4 text-sm">La boutique est fermée pour le moment : revenez bientôt !</p>
                ) : out ? (
                    <p className="rounded-xl bg-muted p-4 text-sm font-medium">Épuisé{hasChoice ? " dans ce choix" : ""}.</p>
                ) : (
                    <div className="flex flex-col gap-3">
                        <div className="flex flex-wrap items-center gap-3">
                            <div className="flex items-center rounded-lg border">
                                <Button type="button" variant="ghost" size="icon" aria-label="Un de moins"
                                        disabled={quantity <= 1} onClick={() => setQuantity(q => q - 1)}>
                                    <Minus className="size-4"/>
                                </Button>
                                <span className="w-10 text-center tabular-nums" aria-live="polite">{quantity}</span>
                                <Button type="button" variant="ghost" size="icon" aria-label="Un de plus"
                                        disabled={quantity >= max} onClick={() => setQuantity(q => q + 1)}>
                                    <Plus className="size-4"/>
                                </Button>
                            </div>
                            <Button size="lg" className="flex-1 sm:flex-none" disabled={max < 1} onClick={add}>
                                <ShoppingBag className="mr-2 size-4"/> Ajouter au panier
                            </Button>
                        </div>
                        {variant.available !== null && variant.available <= 5 && (
                            <p className="text-sm text-muted-foreground">
                                Plus que {variant.available} disponible{variant.available > 1 ? "s" : ""}.
                            </p>
                        )}
                        {inCart > 0 && (
                            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                                <Check className="size-4 text-primary" aria-hidden/>
                                {inCart} dans votre panier · <Link href="/boutique/panier" className="underline">Voir le panier</Link>
                            </p>
                        )}
                    </div>
                )}

                <div className="whitespace-pre-line leading-relaxed text-muted-foreground">{product.description}</div>

                <p className="text-xs text-muted-foreground">
                    Paiement sécurisé par HelloAsso. Chaque achat soutient les actions de l&apos;association.
                </p>
            </div>
        </div>
    );
}
