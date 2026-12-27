import prisma from "@/lib/prisma";
import type {Prisma} from "../../../generated/prisma";

type Db = Prisma.TransactionClient | typeof prisma;
import {getHelloAssoCheckoutIntent, isHelloAssoSandbox} from "@/lib/helloasso";
import {renderEmailTemplate} from "@/lib/email-template";
import {
    issueInvoiceForOrder,
    issueReceiptForDonation,
    markDocumentsSent,
    markDonationPaid,
    orderAttachments,
    type Payer,
    payerOf,
} from "@/lib/billingServer";
import {escapeHtml} from "@/lib/security/escape";
import {
    availableUnits,
    type CatalogueVariant,
    checkoutPaid,
    formatPrice,
    isPromoCode,
    normalizePromoCode,
    parseShopConfig,
    RESERVATION_MS,
    SHOP_SETTINGS_KEY,
    type ShopConfig,
} from "@/lib/shop";

/**
 * Server side of the shop: catalogue, stock held by unpaid orders, payment confirmation.
 * Server components and actions only.
 */

export async function getShopConfig(): Promise<ShopConfig> {
    const row = await prisma.settings.findUnique({where: {key: SHOP_SETTINGS_KEY}});
    return parseShopConfig(row?.value);
}

/** Units held by orders sent to HelloAsso and not paid yet, by variant. */
export async function reservedUnits(variantIds: string[], db: Db = prisma): Promise<Map<string, number>> {
    if (!variantIds.length) return new Map();
    const rows = await db.shopOrderItem.groupBy({
        by: ["variantId"],
        where: {
            variantId: {in: variantIds},
            order: {status: "PENDING", createdAt: {gt: new Date(Date.now() - RESERVATION_MS)}},
        },
        _sum: {quantity: true},
    });
    return new Map(rows.filter(r => r.variantId).map(r => [r.variantId as string, r._sum.quantity ?? 0]));
}

export interface PublicVariant {
    id: string;
    name: string;
    priceCents: number;
    /** Null: not counted */
    available: number | null;
}

export interface PublicProduct {
    id: string;
    slug: string;
    name: string;
    description: string;
    images: {fileId: string; alt: string}[];
    variants: PublicVariant[];
}

const productInclude = {
    variants: {orderBy: [{order: "asc"}, {priceCents: "asc"}]},
    images: {orderBy: {order: "asc"}},
} satisfies Prisma.ShopProductInclude;

async function toPublic(products: Awaited<ReturnType<typeof findProducts>>): Promise<PublicProduct[]> {
    const reserved = await reservedUnits(products.flatMap(p => p.variants.map(v => v.id)));
    return products.map(p => ({
        id: p.id,
        slug: p.slug,
        name: p.name,
        description: p.description,
        images: p.images.map(i => ({fileId: i.fileId, alt: i.alt || p.name})),
        variants: p.variants.map(v => ({
            id: v.id,
            name: v.name,
            priceCents: v.priceCents,
            available: availableUnits(v.stock, reserved.get(v.id) ?? 0),
        })),
    }));
}

function findProducts(where: {active?: boolean; slug?: string}) {
    return prisma.shopProduct.findMany({
        where,
        include: productInclude,
        orderBy: [{order: "asc"}, {createdAt: "desc"}],
    });
}

/** Products shown in the shop (with at least one variant). */
export async function getPublicProducts(): Promise<PublicProduct[]> {
    const products = await toPublic(await findProducts({active: true}));
    return products.filter(p => p.variants.length > 0);
}

export async function getPublicProduct(slug: string): Promise<PublicProduct | null> {
    const [product] = await toPublic(await findProducts({active: true, slug}));
    return product && product.variants.length ? product : null;
}

/** What the cart needs to price its lines, read from the database. */
export async function catalogueFor(variantIds: string[], db: Db = prisma): Promise<Map<string, CatalogueVariant>> {
    const variants = await db.shopProductVariant.findMany({
        where: {id: {in: variantIds}},
        include: {product: {select: {name: true, active: true}}},
    });
    const reserved = await reservedUnits(variants.map(v => v.id), db);
    return new Map(variants.map(v => [v.id, {
        id: v.id,
        name: v.name,
        priceCents: v.priceCents,
        productName: v.product.name,
        productActive: v.product.active,
        available: availableUnits(v.stock, reserved.get(v.id) ?? 0),
    }]));
}

export function shopBaseUrl(): string {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    // HelloAsso requires HTTPS for every return address
    return appUrl.startsWith("http://") ? appUrl.replace("http://", "https://") : appUrl;
}

/**
 * Asks HelloAsso whether an unpaid order was paid, and records it once: the stock goes down and
 * the buyer and the shop team are told. Safe to call again and from several places at once.
 */
export async function confirmOrderPayment(orderId: string): Promise<"paid" | "pending" | "unknown"> {
    const order = await prisma.shopOrder.findUnique({where: {id: orderId}, include: {items: true}});
    if (!order) return "unknown";
    if (order.status !== "PENDING") return order.status === "CANCELLED" ? "unknown" : "paid";
    if (!order.helloassoIntentId) return "pending";

    let intent;
    try {
        intent = await getHelloAssoCheckoutIntent(order.helloassoIntentId);
    } catch (e) {
        console.error("[shop] could not read the checkout from HelloAsso:", e instanceof Error ? e.message : e);
        return "pending";
    }
    const result = checkoutPaid(intent, order.totalCents, isHelloAssoSandbox());
    if (!result.paid) return "pending";
    await markOrderPaid(order.id, result.helloassoOrderId, payerOf(intent));
    return "paid";
}

/**
 * Records an order as paid, once: the stock goes down and the buyer and the shop team are told.
 * Also for an order a promotion made free, which never goes through HelloAsso.
 */
export async function markOrderPaid(orderId: string, helloassoOrderId: number | null, payer: Payer | null = null) {
    const marked = await prisma.$transaction(async tx => {
        // Only the first caller moves it from PENDING
        const {count} = await tx.shopOrder.updateMany({
            where: {id: orderId, status: "PENDING"},
            data: {status: "PAID", paidAt: new Date(), helloassoOrderId},
        });
        if (!count) return false;
        const items = await tx.shopOrderItem.findMany({where: {orderId}});
        for (const item of items) {
            if (!item.variantId) continue;
            await tx.shopProductVariant.updateMany({
                where: {id: item.variantId, stock: {not: null}},
                data: {stock: {decrement: item.quantity}},
            });
        }
        return true;
    });
    if (!marked) return;
    // The gift added to the order, its invoice and receipt: each failure is logged, none blocks the e-mails
    const donation = await prisma.donation.findUnique({where: {shopOrderId: orderId}, select: {id: true}});
    if (donation) {
        const order = await prisma.shopOrder.findUnique({where: {id: orderId}});
        // The order's own details first; HelloAsso's address when the order has none (pickup)
        const donor: Payer = {
            ...payer,
            email: order?.email ?? payer?.email,
            firstName: order?.firstName ?? payer?.firstName,
            lastName: order?.lastName ?? payer?.lastName,
            ...(order?.delivery === "SHIPPING" && order.addressLine1 ? {
                address: [order.addressLine1, order.addressLine2].filter(Boolean).join(", "),
                postalCode: order.postalCode ?? undefined, city: order.city ?? undefined, country: order.country ?? undefined,
            } : {}),
        };
        await markDonationPaid(donation.id, helloassoOrderId, donor).catch(logBilling("donation not recorded"));
        await issueReceiptForDonation(donation.id).catch(logBilling("receipt not issued"));
    }
    await issueInvoiceForOrder(orderId).catch(logBilling("invoice not issued"));
    await sendOrderEmails(orderId).catch(e =>
        console.error("[shop] order e-mails failed:", e instanceof Error ? e.message : e));
}

const logBilling = (what: string) => (e: unknown) => console.error(`[billing] ${what}:`, e instanceof Error ? e.message : e);

/** A promotion code by what the buyer typed (any case), or null. */
export function findPromoCode(code: string, db: Db = prisma) {
    const normalized = normalizePromoCode(code);
    if (!isPromoCode(normalized)) return Promise.resolve(null);
    return db.shopPromoCode.findUnique({where: {code: normalized}});
}

/** Orders a code counts for: paid ones, and those being paid right now. */
export function promoUses(promoCodeId: string, db: Db = prisma): Promise<number> {
    return db.shopOrder.count({
        where: {
            promoCodeId,
            OR: [
                {status: {in: ["PAID", "SHIPPED", "COMPLETED"]}},
                {status: "PENDING", createdAt: {gt: new Date(Date.now() - RESERVATION_MS)}},
            ],
        },
    });
}

/** Unpaid orders sent to HelloAsso lately, checked again (a lost notification, a closed tab). */
export async function reconcilePendingOrders(maxAgeMs = 48 * 60 * 60 * 1000, limit = 20): Promise<number> {
    const pending = await prisma.shopOrder.findMany({
        where: {status: "PENDING", helloassoIntentId: {not: null}, createdAt: {gt: new Date(Date.now() - maxAgeMs)}},
        select: {id: true},
        orderBy: {createdAt: "desc"},
        take: limit,
    });
    let paid = 0;
    for (const {id} of pending) if (await confirmOrderPayment(id) === "paid") paid++;
    return paid;
}

async function sendOrderEmails(orderId: string) {
    if (!process.env.RESEND_API_KEY) return;
    const order = await prisma.shopOrder.findUnique({where: {id: orderId}, include: {items: true}});
    if (!order) return;
    const config = await getShopConfig();
    const {getResendClient} = await import("@/lib/resend");
    const resend = getResendClient();

    const lines = order.items.map(i =>
        `<li>${i.quantity} × ${escapeHtml(i.productName)}${i.variantName ? ` (${escapeHtml(i.variantName)})` : ""}`
        + ` — ${formatPrice(i.unitPriceCents * i.quantity)}</li>`).join("");
    const totals = `<p>Articles : ${formatPrice(order.itemsCents)}<br>`
        + `${order.delivery === "PICKUP" ? "Retrait sur place" : "Livraison"} : ${formatPrice(order.shippingCents)}<br>`
        + (order.discountCents ? `Code promo ${escapeHtml(order.promoCode ?? "")} : −${formatPrice(order.discountCents)}<br>` : "")
        + (order.donationCents ? `Don au Trèfle 2.0 : ${formatPrice(order.donationCents)}<br>` : "")
        + `<strong>Total payé : ${formatPrice(order.totalCents)}</strong></p>`;
    const delivery = order.delivery === "PICKUP"
        ? `<p><strong>Retrait sur place.</strong> ${escapeHtml(config.pickupInfo).replace(/\n/g, "<br>")}</p>`
        : `<p><strong>Livraison à :</strong><br>${escapeHtml(`${order.firstName} ${order.lastName}`)}<br>`
        + `${escapeHtml(order.addressLine1 ?? "")}<br>${order.addressLine2 ? `${escapeHtml(order.addressLine2)}<br>` : ""}`
        + `${escapeHtml(`${order.postalCode ?? ""} ${order.city ?? ""}`)}<br>${escapeHtml(order.country ?? "")}</p>`;

    const company = order.companyName ? `<p>Commande passée au nom de ${escapeHtml(order.companyName)}.</p>` : "";

    const {files, sent} = await orderAttachments(order.id);
    const documents = [
        sent.invoices.length && "votre facture",
        sent.receipts.length && "le reçu fiscal de votre don",
    ].filter(Boolean).join(" et ");
    const {html: buyer} = renderEmailTemplate({
        title: `Commande ${order.reference} confirmée`,
        content: `<p>Bonjour ${escapeHtml(order.firstName)},</p>`
            + `<p>Merci pour votre commande à la boutique du Trèfle 2.0 ! Votre paiement est bien reçu.</p>`
            + `${company}<ul>${lines}</ul>${totals}${delivery}`
            + (order.donationCents ? `<p>Merci aussi pour votre don, qui soutient l'écoute gratuite et anonyme.</p>` : "")
            + (documents ? `<p>Vous trouverez en pièce jointe ${documents}.</p>` : "")
            + (order.totalCents > 0 ? `<p>Votre reçu de paiement vous est envoyé par HelloAsso.</p>` : "")
            + `<p>Pour toute question, répondez à cet e-mail en rappelant la référence ${order.reference}.</p>`,
    });
    await resend.emails.send({
        from: "Le Trèfle 2.0 <noreply@solar.letrefle.org>",
        to: order.email,
        ...(config.notifyEmail ? {replyTo: config.notifyEmail} : {}),
        subject: `Votre commande ${order.reference} — Boutique du Trèfle 2.0`,
        html: buyer,
        ...(files.length ? {attachments: files} : {}),
    });
    await markDocumentsSent(sent);

    if (config.notifyEmail) {
        const {html: team} = renderEmailTemplate({
            title: `Nouvelle commande ${order.reference}`,
            content: `<p>Une commande vient d'être payée (${formatPrice(order.totalCents)}).</p>${company}<ul>${lines}</ul>${delivery}`
                + `<p>Retrouvez-la dans Solar, menu Boutique.</p>`,
        });
        await resend.emails.send({
            from: "Le Trèfle 2.0 <noreply@solar.letrefle.org>",
            to: config.notifyEmail,
            subject: `Boutique : commande ${order.reference} payée`,
            html: team,
        });
    }
}
