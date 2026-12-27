"use server";

import {z} from "zod";
import prisma from "@/lib/prisma";
import {allowPublicAction, TOO_MANY_REQUESTS} from "@/lib/security/actionRateLimit";
import {createHelloAssoCheckoutIntent} from "@/lib/helloasso";
import {catalogueFor, findPromoCode, getShopConfig, markOrderPaid, promoUses, shopBaseUrl} from "@/lib/shopServer";
import {
    deliveryMethods,
    discountFor,
    helloAssoName,
    MAX_LINES,
    MAX_UNITS_PER_ORDER,
    MAX_ORDER_DONATION_CENTS,
    priceCart,
    promoProblem,
    type PromoRule,
    shippingFor,
    type CartProblem,
} from "@/lib/shop";
import type {ShopOrder} from "../../../../generated/prisma";
import {newAccessToken, newOrderReference} from "@/lib/shopTokens";
import {getBillingConfig} from "@/lib/billingServer";
import {companySchema} from "@/lib/company";

const text = (max: number) => z.string().trim().max(max);

const orderSchema = z.object({
    lines: z.array(z.object({
        variantId: z.string().min(1).max(40),
        quantity: z.number().int().min(1).max(100),
    })).min(1).max(MAX_LINES),
    delivery: z.enum(["SHIPPING", "PICKUP"]),
    firstName: text(100).min(1, "Prénom requis"),
    lastName: text(100).min(1, "Nom requis"),
    email: z.string().trim().email("E-mail invalide").max(255),
    phone: text(40).optional(),
    addressLine1: text(255).optional(),
    addressLine2: text(255).optional(),
    postalCode: text(20).optional(),
    city: text(120).optional(),
    country: text(80).optional(),
    /** Bought in the name of a company: the invoice, and the gift's receipt, are made out to it */
    company: companySchema.optional(),
    comment: text(1000).optional(),
    promoCode: text(60).optional(),
    /** A donation added to the purchase, in cents (0: none) */
    donationCents: z.number().int().min(0).max(MAX_ORDER_DONATION_CENTS).optional(),
    /** Ticked: the buyer accepted the terms of sale */
    accepted: z.literal(true),
});

export type PlaceOrderInput = z.input<typeof orderSchema>;

export type PlaceOrderResult =
    | {redirectUrl: string}
    | {error: string; stock?: {variantId: string; available: number}[]; unavailable?: string[]; promoInvalid?: boolean};

/**
 * Turns a cart into an order and asks HelloAsso for its payment page. Prices, postage and stock
 * come from the database; the browser only says what it wants.
 */
export async function placeOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
    if (!await allowPublicAction("shopOrder")) return {error: TOO_MANY_REQUESTS};
    const parsed = orderSchema.safeParse(input);
    if (!parsed.success) return {error: parsed.error.issues[0]?.message || "Données invalides"};
    const data = parsed.data;
    if (data.lines.reduce((sum, l) => sum + l.quantity, 0) > MAX_UNITS_PER_ORDER) {
        return {error: `${MAX_UNITS_PER_ORDER} articles au plus par commande : pour davantage, écrivez-nous.`};
    }

    const config = await getShopConfig();
    if (!config.enabled) return {error: "La boutique est fermée pour le moment."};
    if (!deliveryMethods(config).includes(data.delivery)) return {error: "Ce mode de livraison n'est pas proposé."};
    const donationCents = data.donationCents ?? 0;
    if (donationCents > 0 && !config.donationEnabled) return {error: "Les dons ne sont plus proposés avec les commandes."};
    if (donationCents > 0 && donationCents < 100) return {error: "Un don ajouté à la commande est d'1 € au moins."};
    if (data.delivery === "SHIPPING" && (!data.addressLine1 || !data.postalCode || !data.city || !data.country)) {
        return {error: "Adresse de livraison incomplète."};
    }

    const company = data.company;
    const companyFields = company
        ? {companyName: company.name, companyLegalForm: company.legalForm, companyNumber: company.number || null} : {};
    const reference = newOrderReference();
    const accessToken = newAccessToken();
    type Outcome =
        | {kind: "problems"; problems: CartProblem[]}
        | {kind: "promo"; error: string}
        | {kind: "order"; order: ShopOrder};
    let outcome: Outcome;
    try {
        // Serializable: two buyers of the last unit cannot both pass the stock check
        outcome = await prisma.$transaction(async (tx): Promise<Outcome> => {
            const catalogue = await catalogueFor(data.lines.map(l => l.variantId), tx);
            const cart = priceCart(data.lines, catalogue);
            if (cart.problems.length) return {kind: "problems", problems: cart.problems};
            const shippingCents = shippingFor(config, data.delivery, cart.itemsCents);
            const shipping = data.delivery === "SHIPPING";
            // The code is checked again here: its dates and uses may have changed since the cart
            let promo = null;
            let discountCents = 0;
            if (data.promoCode) {
                promo = await findPromoCode(data.promoCode, tx);
                const problem = promoProblem(promo, promo ? await promoUses(promo.id, tx) : 0);
                if (problem || !promo) return {kind: "promo", error: problem ?? "Ce code promo n'existe pas."};
                discountCents = discountFor(promo, cart.itemsCents, shippingCents);
            }
            const order = await tx.shopOrder.create({
                data: {
                    reference,
                    accessToken,
                    email: data.email,
                    firstName: data.firstName,
                    lastName: data.lastName,
                    phone: data.phone || null,
                    delivery: data.delivery,
                    addressLine1: shipping ? data.addressLine1 : null,
                    addressLine2: shipping ? data.addressLine2 || null : null,
                    postalCode: shipping ? data.postalCode : null,
                    city: shipping ? data.city : null,
                    country: shipping ? data.country : null,
                    ...companyFields,
                    ...(company ? {
                        billingAddress: company.address, billingPostalCode: company.postalCode,
                        billingCity: company.city, billingCountry: company.country || null,
                    } : {}),
                    comment: data.comment || null,
                    itemsCents: cart.itemsCents,
                    shippingCents,
                    discountCents,
                    donationCents,
                    totalCents: cart.itemsCents + shippingCents - discountCents + donationCents,
                    promoCodeId: promo?.id ?? null,
                    promoCode: promo?.code ?? null,
                    items: {create: cart.lines},
                    // Recorded with the order; it counts once the order is paid
                    ...(donationCents ? {donation: {create: {
                        amountCents: donationCents, source: "SHOP", ...companyFields,
                        ...(company ? {
                            address: company.address, postalCode: company.postalCode, city: company.city, country: company.country || null,
                        } : {}),
                    }}} : {}),
                },
            });
            return {kind: "order", order};
        }, {isolationLevel: "Serializable"});
    } catch (e) {
        console.error("[shop] order not created:", e instanceof Error ? e.message : e);
        return {error: "La commande n'a pas pu être enregistrée. Réessayez dans un instant."};
    }

    if (outcome.kind === "promo") return {error: outcome.error, promoInvalid: true};
    if (outcome.kind === "problems") {
        const problems = outcome.problems;
        const stock = problems.flatMap(p => p.kind === "stock" ? [{variantId: p.variantId, available: p.available}] : []);
        const unavailable = problems.flatMap(p => p.kind === "unavailable" ? [p.variantId] : []);
        if (problems.some(p => p.kind === "empty")) return {error: "Votre panier est vide."};
        return {
            error: stock.length
                ? "Certains articles ne sont plus disponibles en quantité suffisante : votre panier a été ajusté."
                : "Certains articles ne sont plus en vente : ils ont été retirés de votre panier.",
            stock,
            unavailable,
        };
    }

    const order = outcome.order;
    const base = shopBaseUrl();
    const page = `${base}/boutique/commande/${order.id}?t=${accessToken}`;
    // Nothing to pay (a code took everything off): no HelloAsso
    if (order.totalCents === 0) {
        await markOrderPaid(order.id, null);
        return {redirectUrl: `/boutique/commande/${order.id}?t=${accessToken}`};
    }
    const firstName = helloAssoName(data.firstName);
    const lastName = helloAssoName(data.lastName);
    try {
        const intent = await createHelloAssoCheckoutIntent({
            totalAmount: order.totalCents,
            initialAmount: order.totalCents,
            itemName: `Boutique Le Trefle 2.0 - commande ${reference}${donationCents ? " (dont don)" : ""}`,
            backUrl: `${base}/boutique/panier`,
            errorUrl: `${page}&erreur=1`,
            returnUrl: page,
            containsDonation: donationCents > 0,
            metadata: {shopOrderId: order.id, reference},
            payer: {
                email: data.email,
                ...(company ? {companyName: company.name} : {}),
                ...(firstName && lastName && firstName.toLowerCase() !== lastName.toLowerCase() ? {firstName, lastName} : {}),
            },
        });
        await prisma.shopOrder.update({where: {id: order.id}, data: {helloassoIntentId: intent.id}});
        return {redirectUrl: intent.redirectUrl};
    } catch (e) {
        console.error("[shop] HelloAsso checkout failed:", e instanceof Error ? e.message.slice(0, 300) : e);
        // Nothing was paid: the order lets its articles go at once
        await prisma.shopOrder.update({where: {id: order.id}, data: {status: "CANCELLED"}}).catch(() => {});
        await prisma.donation.updateMany({where: {shopOrderId: order.id, status: "PENDING"}, data: {status: "CANCELLED"}}).catch(() => {});
        return {error: "Le paiement n'a pas pu être préparé. Réessayez plus tard."};
    }
}

export interface CartView {
    open: boolean;
    lines: {
        variantId: string;
        slug: string;
        productName: string;
        variantName: string;
        priceCents: number;
        imageFileId: string | null;
        /** Null: not counted */
        available: number | null;
        onSale: boolean;
    }[];
    deliveries: ("SHIPPING" | "PICKUP")[];
    shippingCents: number;
    freeShippingFromCents: number | null;
    pickupInfo: string;
    /** The cart offers to add a donation, with these amounts and words */
    donation: {suggestionsCents: number[]; message: string; receipt: boolean} | null;
}

/** The current names, prices and stock of the cart's articles, and how they can be delivered. */
export async function getCartView(variantIds: string[]): Promise<CartView> {
    const ids = z.array(z.string().min(1).max(40)).max(MAX_LINES).safeParse(variantIds);
    const config = await getShopConfig();
    const variants = ids.success && ids.data.length ? await prisma.shopProductVariant.findMany({
        where: {id: {in: ids.data}},
        include: {product: {select: {slug: true, name: true, active: true, images: {orderBy: {order: "asc"}, take: 1}}}},
    }) : [];
    const catalogue = await catalogueFor(variants.map(v => v.id));
    return {
        open: config.enabled,
        lines: variants.map(v => ({
            variantId: v.id,
            slug: v.product.slug,
            productName: v.product.name,
            variantName: v.name,
            priceCents: v.priceCents,
            imageFileId: v.product.images[0]?.fileId ?? null,
            available: catalogue.get(v.id)?.available ?? null,
            onSale: v.product.active,
        })),
        deliveries: deliveryMethods(config),
        shippingCents: config.shippingCents,
        freeShippingFromCents: config.freeShippingFromCents,
        pickupInfo: config.pickupInfo,
        donation: config.donationEnabled ? {
            suggestionsCents: config.donationSuggestionsCents,
            message: config.donationMessage,
            receipt: (await getBillingConfig()).receipts.enabled,
        } : null,
    };
}

/** What a promotion code takes off, to show it in the cart; the order checks it again. */
export async function checkPromoCode(code: string): Promise<{code: string; rule: PromoRule} | {error: string}> {
    if (!await allowPublicAction("promoCheck")) return {error: TOO_MANY_REQUESTS};
    if (typeof code !== "string" || code.length > 60) return {error: "Ce code promo n'existe pas."};
    const promo = await findPromoCode(code);
    const problem = promoProblem(promo, promo ? await promoUses(promo.id) : 0);
    if (problem || !promo) return {error: problem ?? "Ce code promo n'existe pas."};
    return {code: promo.code, rule: {kind: promo.kind, value: promo.value, includesShipping: promo.includesShipping}};
}
