import Link from "next/link";
import {notFound} from "next/navigation";
import {CheckCircle, Clock, FileText, XCircle} from "lucide-react";
import prisma from "@/lib/prisma";
import {constructMetadata} from "@/lib/metadata";
import {formatPrice, sameToken} from "@/lib/shop";
import {confirmOrderPayment, getShopConfig} from "@/lib/shopServer";
import {ShopShell} from "@/components/shop/shop-shell";
import {ClearCart} from "@/components/shop/clear-cart";
import {Button} from "@/components/ui/button";

export const dynamic = "force-dynamic";

export const metadata = constructMetadata({share: "commande", title: "Votre commande - Boutique", noIndex: true});

type Props = {
    params: Promise<{id: string}>;
    searchParams: Promise<{t?: string; erreur?: string}>;
};

/**
 * Where HelloAsso brings the buyer back. The address carries the order's secret; whether it is
 * paid is asked to HelloAsso, never read from the address.
 */
export default async function OrderPage({params, searchParams}: Props) {
    const {id} = await params;
    const {t, erreur} = await searchParams;
    if (!/^[a-z0-9]{10,40}$/.test(id) || typeof t !== "string") notFound();
    const found = await prisma.shopOrder.findUnique({where: {id}, select: {accessToken: true}});
    if (!found || !sameToken(found.accessToken, t)) notFound();

    await confirmOrderPayment(id);
    const [order, config] = await Promise.all([
        prisma.shopOrder.findUnique({
            where: {id},
            include: {
                items: true,
                invoices: {where: {kind: "INVOICE"}, select: {number: true}, take: 1},
                donation: {select: {receipts: {where: {cancelledAt: null}, select: {number: true}, take: 1}}},
            },
        }),
        getShopConfig(),
    ]);
    if (!order) notFound();

    const paid = order.status !== "PENDING" && order.status !== "CANCELLED";
    const retry = new URLSearchParams({t});
    const invoice = order.invoices[0];
    const receipt = order.donation?.receipts[0];

    return (
        <ShopShell>
            <div className="mx-auto max-w-xl">
                {paid && <ClearCart/>}
                <div className="mb-8 text-center">
                    <div className="mb-4 inline-flex rounded-full bg-primary/15 p-4 text-primary">
                        {paid ? <CheckCircle className="size-12"/> : order.status === "CANCELLED"
                            ? <XCircle className="size-12 text-destructive"/> : <Clock className="size-12"/>}
                    </div>
                    <h1 className="mb-2 text-3xl font-semibold">
                        {paid ? "Merci pour votre commande !" : order.status === "CANCELLED" ? "Commande annulée"
                            : erreur ? "Le paiement n'a pas abouti" : "Paiement en cours de vérification"}
                    </h1>
                    <p className="text-muted-foreground">
                        {paid
                            ? <>{order.totalCents > 0 ? "Votre paiement est bien reçu. " : ""}Un e-mail de confirmation est envoyé à {order.email}.</>
                            : order.status === "CANCELLED"
                                ? "Cette commande a été annulée."
                                : erreur
                                    ? "Aucun montant n'a été prélevé. Vous pouvez réessayer depuis votre panier."
                                    : "HelloAsso ne nous a pas encore confirmé le paiement. Actualisez cette page dans un instant."}
                    </p>
                    <p className="mt-2 text-sm text-muted-foreground">Référence : <strong>{order.reference}</strong></p>
                </div>

                <div className="rounded-2xl border bg-background p-6">
                    <ul className="flex flex-col gap-2 text-sm">
                        {order.items.map(i => (
                            <li key={i.id} className="flex justify-between gap-4">
                                <span>{i.quantity} × {i.productName}{i.variantName && ` (${i.variantName})`}</span>
                                <span className="tabular-nums">{formatPrice(i.unitPriceCents * i.quantity)}</span>
                            </li>
                        ))}
                        <li className="flex justify-between gap-4 text-muted-foreground">
                            <span>{order.delivery === "PICKUP" ? "Retrait sur place" : "Livraison"}</span>
                            <span className="tabular-nums">{order.shippingCents ? formatPrice(order.shippingCents) : "Gratuit"}</span>
                        </li>
                        {order.discountCents > 0 && (
                            <li className="flex justify-between gap-4 text-primary">
                                <span>Code promo {order.promoCode}</span>
                                <span className="tabular-nums">−{formatPrice(order.discountCents)}</span>
                            </li>
                        )}
                        {order.donationCents > 0 && (
                            <li className="flex justify-between gap-4">
                                <span>Don au Trèfle 2.0, merci !</span>
                                <span className="tabular-nums">{formatPrice(order.donationCents)}</span>
                            </li>
                        )}
                        <li className="mt-2 flex justify-between gap-4 border-t pt-3 font-semibold">
                            <span>Total</span><span className="tabular-nums">{formatPrice(order.totalCents)}</span>
                        </li>
                    </ul>
                    {paid && (invoice || receipt) && (
                        <div className="mt-4 flex flex-wrap gap-2 border-t pt-4">
                            {invoice && (
                                <Button asChild size="sm" variant="outline">
                                    <a href={`/api/boutique/commande/${order.id}/facture?${retry}`}>
                                        <FileText className="mr-2 size-4"/> Facture {invoice.number}
                                    </a>
                                </Button>
                            )}
                            {receipt && (
                                <Button asChild size="sm" variant="outline">
                                    <a href={`/api/boutique/commande/${order.id}/recu?${retry}`}>
                                        <FileText className="mr-2 size-4"/> Reçu fiscal {receipt.number}
                                    </a>
                                </Button>
                            )}
                        </div>
                    )}
                    {paid && order.delivery === "PICKUP" && config.pickupInfo && (
                        <p className="mt-4 whitespace-pre-line rounded-lg bg-muted p-3 text-sm">{config.pickupInfo}</p>
                    )}
                </div>

                <div className="mt-8 flex flex-col gap-3">
                    {!paid && order.status === "PENDING" && (
                        erreur
                            ? <Button asChild size="lg"><Link href="/boutique/panier">Revenir au panier</Link></Button>
                            : <Button asChild size="lg"><Link href={`/boutique/commande/${order.id}?${retry}`}>Actualiser</Link></Button>
                    )}
                    <Button asChild variant={paid ? "default" : "outline"} size="lg">
                        <Link href="/boutique">Retour à la boutique</Link>
                    </Button>
                </div>
            </div>
        </ShopShell>
    );
}
