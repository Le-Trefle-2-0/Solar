"use client";

import {useEffect, useMemo, useState} from "react";
import Link from "next/link";
import {toast} from "sonner";
import {Heart, Loader2, Lock, Minus, Plus, ShoppingBag, Tag, Trash2, X} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Textarea} from "@/components/ui/textarea";
import {Checkbox} from "@/components/ui/checkbox";
import {RadioGroup, RadioGroupItem} from "@/components/ui/radio-group";
import {cn} from "@/lib/utils";
import {discountFor, formatPrice, MAX_ORDER_DONATION_CENTS, MAX_QUANTITY_PER_LINE, promoLabel, type PromoRule} from "@/lib/shop";
import {type CartItem, refreshCart, setCartQuantity, useCart} from "@/lib/shop-cart";
import {type CartView, checkPromoCode, getCartView, placeOrder} from "@/app/actions/shop";
import {CompanyFields} from "@/components/company-fields";
import {EMPTY_COMPANY} from "@/lib/company";
import {ProductImage} from "./product-image";

type Delivery = "SHIPPING" | "PICKUP";

const field = "flex flex-col gap-1.5";

export function CartPage() {
    const cart = useCart();
    const [view, setView] = useState<CartView | null>(null);
    const [delivery, setDelivery] = useState<Delivery | null>(null);
    const [form, setForm] = useState({
        firstName: "", lastName: "", email: "", phone: "",
        addressLine1: "", addressLine2: "", postalCode: "", city: "", country: "France", comment: "",
    });
    const [asCompany, setAsCompany] = useState(false);
    const [company, setCompany] = useState(EMPTY_COMPANY);
    const [accepted, setAccepted] = useState(false);
    const [sending, setSending] = useState(false);
    const [promoInput, setPromoInput] = useState("");
    const [promo, setPromo] = useState<{code: string; rule: PromoRule} | null>(null);
    const [checkingPromo, setCheckingPromo] = useState(false);
    /** The donation added: none, one of the amounts offered, or one typed */
    const [donationChoice, setDonationChoice] = useState<number | "custom">(0);
    const [customDonation, setCustomDonation] = useState("");

    const ids = useMemo(() => cart.map(i => i.variantId).sort().join(","), [cart]);

    // The latest names, prices and stock, every time the cart's articles change
    useEffect(() => {
        let gone = false;
        getCartView(ids ? ids.split(",") : []).then(v => {
            if (gone) return;
            setView(v);
            setDelivery(d => d && v.deliveries.includes(d) ? d : v.deliveries[0] ?? null);
            const fresh = new Map(v.lines.map(l => [l.variantId, l]));
            refreshCart(item => {
                const l = fresh.get(item.variantId);
                if (!l || !l.onSale) return null;
                const next: CartItem = {
                    ...item, slug: l.slug, productName: l.productName, variantName: l.variantName,
                    priceCents: l.priceCents, imageFileId: l.imageFileId,
                };
                if (l.available !== null) next.quantity = Math.min(next.quantity, l.available);
                return next.quantity > 0 ? next : null;
            });
        }).catch(() => !gone && toast.error("Le panier n'a pas pu être mis à jour."));
        return () => {
            gone = true;
        };
    }, [ids]);

    const available = (variantId: string) => view?.lines.find(l => l.variantId === variantId)?.available ?? null;
    const itemsCents = cart.reduce((s, i) => s + i.priceCents * i.quantity, 0);
    const shippingCents = !view || delivery !== "SHIPPING" ? 0
        : view.freeShippingFromCents !== null && itemsCents >= view.freeShippingFromCents ? 0 : view.shippingCents;
    const discountCents = promo ? discountFor(promo.rule, itemsCents, shippingCents) : 0;
    const customCents = Math.round(Number(customDonation.replace(",", ".")) * 100);
    const donationCents = !view?.donation ? 0
        : donationChoice === "custom"
            ? Number.isFinite(customCents) && customCents >= 100 ? Math.min(customCents, MAX_ORDER_DONATION_CENTS) : 0
            : donationChoice;
    const totalCents = itemsCents + shippingCents - discountCents + donationCents;

    const applyPromo = async () => {
        if (!promoInput.trim()) return;
        setCheckingPromo(true);
        try {
            const result = await checkPromoCode(promoInput);
            if ("error" in result) toast.error(result.error);
            else {
                setPromo(result);
                setPromoInput("");
            }
        } catch {
            toast.error("Le code n'a pas pu être vérifié.");
        }
        setCheckingPromo(false);
    };

    const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setForm(f => ({...f, [key]: e.target.value}));

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!delivery || !accepted || !cart.length) return;
        setSending(true);
        try {
            const result = await placeOrder({
                lines: cart.map(i => ({variantId: i.variantId, quantity: i.quantity})),
                delivery,
                ...form,
                ...(asCompany ? {company} : {}),
                promoCode: promo?.code,
                donationCents,
                accepted: true,
            });
            if ("redirectUrl" in result) {
                // The cart empties once the order is paid (its page), not before: one may come back
                window.location.assign(result.redirectUrl);
                return;
            }
            toast.error(result.error);
            if (result.promoInvalid) setPromo(null);
            if (result.stock?.length || result.unavailable?.length) {
                const stock = new Map(result.stock?.map(s => [s.variantId, s.available]));
                const gone = new Set(result.unavailable);
                refreshCart(item => gone.has(item.variantId) ? null
                    : stock.has(item.variantId) ? {...item, quantity: stock.get(item.variantId)!} : item);
            }
        } catch {
            toast.error("Une erreur est survenue. Réessayez dans un instant.");
        }
        setSending(false);
    };

    if (!cart.length) {
        return (
            <div className="py-16 text-center">
                <ShoppingBag className="mx-auto mb-4 size-12 text-muted-foreground/50" aria-hidden/>
                <h1 className="mb-2 text-2xl font-semibold">Votre panier est vide</h1>
                <p className="mb-6 text-muted-foreground">Découvrez les articles de l&apos;association.</p>
                <Button asChild><Link href="/boutique">Voir la boutique</Link></Button>
            </div>
        );
    }

    return (
        <div>
            <h1 className="mb-8 text-3xl font-semibold tracking-tight font-barlow">Votre panier</h1>
            <form onSubmit={submit} className="grid gap-8 lg:grid-cols-[1fr_380px]">
                <div className="flex flex-col gap-8">
                    <ul className="divide-y rounded-2xl border bg-background">
                        {cart.map(item => {
                            const max = Math.min(MAX_QUANTITY_PER_LINE, available(item.variantId) ?? MAX_QUANTITY_PER_LINE);
                            return (
                                <li key={item.variantId} className="flex gap-4 p-4">
                                    <Link href={`/boutique/${item.slug}`} className="shrink-0">
                                        <ProductImage fileId={item.imageFileId} alt={item.productName}
                                                      className="size-20 rounded-lg sm:size-24"/>
                                    </Link>
                                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                                        <div className="flex justify-between gap-2">
                                            <div className="min-w-0">
                                                <Link href={`/boutique/${item.slug}`} className="font-medium hover:underline">
                                                    {item.productName}
                                                </Link>
                                                {item.variantName && <p className="text-sm text-muted-foreground">{item.variantName}</p>}
                                            </div>
                                            <p className="font-medium tabular-nums">{formatPrice(item.priceCents * item.quantity)}</p>
                                        </div>
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center rounded-lg border">
                                                <Button type="button" variant="ghost" size="icon" className="size-8"
                                                        aria-label={`Un ${item.productName} de moins`}
                                                        onClick={() => setCartQuantity(item.variantId, item.quantity - 1)}>
                                                    <Minus className="size-3.5"/>
                                                </Button>
                                                <span className="w-8 text-center text-sm tabular-nums">{item.quantity}</span>
                                                <Button type="button" variant="ghost" size="icon" className="size-8"
                                                        aria-label={`Un ${item.productName} de plus`} disabled={item.quantity >= max}
                                                        onClick={() => setCartQuantity(item.variantId, item.quantity + 1)}>
                                                    <Plus className="size-3.5"/>
                                                </Button>
                                            </div>
                                            <Button type="button" variant="ghost" size="sm" className="text-muted-foreground"
                                                    onClick={() => setCartQuantity(item.variantId, 0)}>
                                                <Trash2 className="mr-1.5 size-4"/> Retirer
                                            </Button>
                                        </div>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>

                    <section className="flex flex-col gap-4 rounded-2xl border bg-background p-6">
                        <h2 className="text-lg font-semibold">Livraison</h2>
                        {!view ? (
                            <Loader2 className="size-5 animate-spin text-muted-foreground"/>
                        ) : !view.deliveries.length ? (
                            <p className="text-sm text-muted-foreground">Aucun mode de livraison n&apos;est proposé pour le moment.</p>
                        ) : (
                            <RadioGroup value={delivery ?? undefined} onValueChange={v => setDelivery(v as Delivery)}
                                        className="grid gap-3 sm:grid-cols-2">
                                {view.deliveries.map(d => (
                                    <Label key={d} htmlFor={`delivery-${d}`}
                                           className={cn("flex cursor-pointer items-start gap-3 rounded-xl border p-4 font-normal",
                                               delivery === d && "border-primary bg-primary/5")}>
                                        <RadioGroupItem value={d} id={`delivery-${d}`} className="mt-0.5"/>
                                        <span className="flex flex-col gap-0.5">
                                            <span className="font-medium">{d === "SHIPPING" ? "Envoi postal" : "Retrait sur place"}</span>
                                            <span className="text-sm text-muted-foreground">
                                                {d === "PICKUP" ? "Gratuit"
                                                    : view.freeShippingFromCents !== null && itemsCents >= view.freeShippingFromCents ? "Offert"
                                                        : formatPrice(view.shippingCents)}
                                                {d === "SHIPPING" && view.freeShippingFromCents !== null && itemsCents < view.freeShippingFromCents
                                                    && ` · offert dès ${formatPrice(view.freeShippingFromCents)}`}
                                            </span>
                                        </span>
                                    </Label>
                                ))}
                            </RadioGroup>
                        )}
                        {delivery === "PICKUP" && view?.pickupInfo && (
                            <p className="whitespace-pre-line rounded-lg bg-muted p-3 text-sm">{view.pickupInfo}</p>
                        )}
                    </section>

                    <section className="flex flex-col gap-4 rounded-2xl border bg-background p-6">
                        <h2 className="text-lg font-semibold">Vos coordonnées</h2>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className={field}>
                                <Label htmlFor="firstName">Prénom</Label>
                                <Input id="firstName" autoComplete="given-name" required maxLength={100}
                                       value={form.firstName} onChange={set("firstName")}/>
                            </div>
                            <div className={field}>
                                <Label htmlFor="lastName">Nom</Label>
                                <Input id="lastName" autoComplete="family-name" required maxLength={100}
                                       value={form.lastName} onChange={set("lastName")}/>
                            </div>
                            <div className={field}>
                                <Label htmlFor="email">E-mail</Label>
                                <Input id="email" type="email" autoComplete="email" required maxLength={255}
                                       value={form.email} onChange={set("email")}/>
                            </div>
                            <div className={field}>
                                <Label htmlFor="phone">Téléphone <span className="text-muted-foreground">(facultatif)</span></Label>
                                <Input id="phone" type="tel" autoComplete="tel" maxLength={40}
                                       value={form.phone} onChange={set("phone")}/>
                            </div>
                        </div>
                        {delivery === "SHIPPING" && (
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div className={cn(field, "sm:col-span-2")}>
                                    <Label htmlFor="addressLine1">Adresse</Label>
                                    <Input id="addressLine1" autoComplete="address-line1" required maxLength={255}
                                           value={form.addressLine1} onChange={set("addressLine1")}/>
                                </div>
                                <div className={cn(field, "sm:col-span-2")}>
                                    <Label htmlFor="addressLine2">Complément <span className="text-muted-foreground">(facultatif)</span></Label>
                                    <Input id="addressLine2" autoComplete="address-line2" maxLength={255}
                                           value={form.addressLine2} onChange={set("addressLine2")}/>
                                </div>
                                <div className={field}>
                                    <Label htmlFor="postalCode">Code postal</Label>
                                    <Input id="postalCode" autoComplete="postal-code" required maxLength={20}
                                           value={form.postalCode} onChange={set("postalCode")}/>
                                </div>
                                <div className={field}>
                                    <Label htmlFor="city">Ville</Label>
                                    <Input id="city" autoComplete="address-level2" required maxLength={120}
                                           value={form.city} onChange={set("city")}/>
                                </div>
                                <div className={field}>
                                    <Label htmlFor="country">Pays</Label>
                                    <Input id="country" autoComplete="country-name" required maxLength={80}
                                           value={form.country} onChange={set("country")}/>
                                </div>
                            </div>
                        )}
                        <div className="flex flex-col gap-4 rounded-xl border p-4">
                            <div className="flex items-center gap-2">
                                <Checkbox id="as-company" checked={asCompany} onCheckedChange={v => setAsCompany(v === true)}/>
                                <Label htmlFor="as-company">Je commande au nom d&apos;une entreprise</Label>
                            </div>
                            {asCompany && (
                                <>
                                    <CompanyFields value={company} onChange={setCompany}/>
                                    {delivery === "SHIPPING" && (
                                        <Button type="button" variant="outline" size="sm" className="self-start"
                                                onClick={() => setCompany(c => ({
                                                    ...c, address: [form.addressLine1, form.addressLine2].filter(Boolean).join(", ").slice(0, 255),
                                                    postalCode: form.postalCode, city: form.city, country: form.country,
                                                }))}>
                                            Reprendre l&apos;adresse de livraison
                                        </Button>
                                    )}
                                    <p className="text-sm text-muted-foreground">
                                        La facture{view?.donation?.receipt ? ", et le reçu fiscal si vous ajoutez un don, seront établis" : " sera établie"} au
                                        nom de l&apos;entreprise.
                                    </p>
                                </>
                            )}
                        </div>
                        <div className={field}>
                            <Label htmlFor="comment">Un mot pour nous <span className="text-muted-foreground">(facultatif)</span></Label>
                            <Textarea id="comment" rows={3} maxLength={1000} value={form.comment} onChange={set("comment")}/>
                        </div>
                    </section>
                </div>

                <aside className="flex h-fit flex-col gap-4 rounded-2xl border bg-background p-6 lg:sticky lg:top-24">
                    <h2 className="text-lg font-semibold">Récapitulatif</h2>
                    <dl className="flex flex-col gap-2 text-sm">
                        <div className="flex justify-between"><dt>Articles</dt><dd className="tabular-nums">{formatPrice(itemsCents)}</dd></div>
                        <div className="flex justify-between">
                            <dt>{delivery === "PICKUP" ? "Retrait" : "Livraison"}</dt>
                            <dd className="tabular-nums">{shippingCents ? formatPrice(shippingCents) : "Gratuit"}</dd>
                        </div>
                        {promo && (
                            <div className="flex justify-between text-primary">
                                <dt className="flex items-center gap-1.5">
                                    <Tag className="size-3.5" aria-hidden/> {promo.code}
                                    <button type="button" aria-label="Retirer le code promo" onClick={() => setPromo(null)}
                                            className="rounded p-0.5 text-muted-foreground hover:bg-muted">
                                        <X className="size-3.5"/>
                                    </button>
                                </dt>
                                <dd className="tabular-nums">−{formatPrice(discountCents)}</dd>
                            </div>
                        )}
                        {donationCents > 0 && (
                            <div className="flex justify-between">
                                <dt className="flex items-center gap-1.5"><Heart className="size-3.5 text-primary" aria-hidden/> Don</dt>
                                <dd className="tabular-nums">{formatPrice(donationCents)}</dd>
                            </div>
                        )}
                        <div className="mt-2 flex justify-between border-t pt-3 text-base font-semibold">
                            <dt>Total</dt><dd className="tabular-nums">{formatPrice(totalCents)}</dd>
                        </div>
                    </dl>
                    {promo ? (
                        <p className="-mt-2 text-xs text-muted-foreground">Code {promo.code} : {promoLabel(promo.rule)}</p>
                    ) : (
                        <div className="flex gap-2">
                            <Input aria-label="Code promo" placeholder="Code promo" maxLength={60} value={promoInput}
                                   onChange={e => setPromoInput(e.target.value)}
                                   onKeyDown={e => {
                                       if (e.key === "Enter") {
                                           e.preventDefault();
                                           applyPromo();
                                       }
                                   }}/>
                            <Button type="button" variant="outline" disabled={checkingPromo || !promoInput.trim()} onClick={applyPromo}>
                                {checkingPromo ? <Loader2 className="size-4 animate-spin"/> : "Appliquer"}
                            </Button>
                        </div>
                    )}
                    {view?.donation && (
                        <fieldset className="flex flex-col gap-2 rounded-xl border border-primary/20 bg-primary/5 p-4">
                            <legend className="sr-only">Ajouter un don</legend>
                            <p className="flex items-start gap-2 text-sm">
                                <Heart className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden/>
                                <span>{view.donation.message}</span>
                            </p>
                            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Montant du don">
                                {[0, ...view.donation.suggestionsCents].map(cents => (
                                    <Button key={cents} type="button" size="sm" role="radio" aria-checked={donationChoice === cents}
                                            variant={donationChoice === cents ? "default" : "outline"}
                                            onClick={() => setDonationChoice(cents)}>
                                        {cents ? formatPrice(cents) : "Non merci"}
                                    </Button>
                                ))}
                                <Button type="button" size="sm" role="radio" aria-checked={donationChoice === "custom"}
                                        variant={donationChoice === "custom" ? "default" : "outline"}
                                        onClick={() => setDonationChoice("custom")}>
                                    Autre
                                </Button>
                            </div>
                            {donationChoice === "custom" && (
                                <div className="flex items-center gap-2">
                                    <Input aria-label="Montant du don en euros" inputMode="decimal" className="w-28 bg-background"
                                           placeholder="15" value={customDonation} autoFocus
                                           onChange={e => setCustomDonation(e.target.value)}/>
                                    <span className="text-sm text-muted-foreground">€ (1 € au moins)</span>
                                </div>
                            )}
                            {donationCents > 0 && view.donation.receipt && (
                                <p className="text-xs text-muted-foreground">
                                    Ce don vous vaudra un reçu fiscal, envoyé avec votre confirmation de commande : il ouvre
                                    droit à une réduction d&apos;impôt. {asCompany
                                        ? "Il est établi au nom de l'entreprise."
                                        : "Il est établi à l'adresse de livraison, ou à celle saisie sur HelloAsso."}
                                </p>
                            )}
                        </fieldset>
                    )}
                    <div className="flex items-start gap-2">
                        <Checkbox id="accepted" checked={accepted} onCheckedChange={v => setAccepted(v === true)} className="mt-0.5"/>
                        <Label htmlFor="accepted" className="text-sm font-normal leading-snug">
                            J&apos;accepte les <Link href="/boutique/conditions" target="_blank" className="underline">conditions de vente</Link>.
                        </Label>
                    </div>
                    <Button type="submit" size="lg" disabled={sending || !accepted || !delivery || !view?.open}>
                        {sending ? <Loader2 className="mr-2 size-4 animate-spin"/> : <Lock className="mr-2 size-4"/>}
                        {totalCents > 0 ? `Payer ${formatPrice(totalCents)}` : "Valider la commande"}
                    </Button>
                    {view && !view.open && <p className="text-sm text-destructive">La boutique est fermée pour le moment.</p>}
                    <p className="text-xs text-muted-foreground">
                        Vous serez redirigé vers HelloAsso pour le paiement sécurisé, puis ramené ici. HelloAsso vous
                        proposera de laisser une contribution facultative à son fonctionnement : vous pouvez la mettre à 0 €.
                    </p>
                </aside>
            </form>
        </div>
    );
}
