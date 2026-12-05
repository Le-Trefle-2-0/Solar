"use server";

import {z} from "zod";
import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {getFileMeta, storageFetch} from "@/lib/storageClient";
import {isFileId} from "@/lib/security/fileAccess";
import {
    holdsStock,
    isPromoCode,
    MAX_ORDER_DONATION_CENTS,
    isSlug,
    NEXT_STATUSES,
    normalizePromoCode,
    parisDay,
    parseShopConfig,
    SHOP_SETTINGS_KEY,
    slugify,
} from "@/lib/shop";
import {reconcilePendingOrders} from "@/lib/shopServer";
import {emailCreditNote, issueCreditNoteForOrder} from "@/lib/billingServer";

/** The shop's admin (Solar > Boutique): shop.manage only. */

async function requireShop() {
    const access = await getAccess();
    if (!access || !can(access.permissions, "shop.manage")) throw new Error("Non autorisé");
    return access;
}

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
/** Addresses of the shop's own pages: no product may take them */
const RESERVED_SLUGS = new Set(["panier", "commande", "conditions"]);

export type AdminProduct = Awaited<ReturnType<typeof loadProducts>>[number];
export type AdminOrder = Awaited<ReturnType<typeof loadOrders>>[number];

function loadProducts() {
    return prisma.shopProduct.findMany({
        include: {
            variants: {orderBy: [{order: "asc"}, {priceCents: "asc"}]},
            images: {orderBy: {order: "asc"}},
        },
        orderBy: [{order: "asc"}, {createdAt: "desc"}],
    });
}

function loadOrders() {
    return prisma.shopOrder.findMany({
        where: {
            // Unpaid orders older than a week are of no use to anyone
            OR: [{status: {not: "PENDING"}}, {createdAt: {gt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)}}],
        },
        include: {items: true},
        orderBy: {createdAt: "desc"},
        take: 500,
    });
}

export async function getShopAdminData() {
    await requireShop();
    // Payments whose notification was lost are found here at the latest
    await reconcilePendingOrders().catch(e =>
        console.error("[shop] reconcile failed:", e instanceof Error ? e.message : e));
    const [products, orders, config] = await Promise.all([
        loadProducts(),
        loadOrders(),
        prisma.settings.findUnique({where: {key: SHOP_SETTINGS_KEY}}),
    ]);
    return {products, orders, config: parseShopConfig(config?.value)};
}

/** What the shop's section of the configuration shows: its settings and promotion codes. */
export async function getShopSettingsData() {
    await requireShop();
    const [config, promoCodes] = await Promise.all([
        prisma.settings.findUnique({where: {key: SHOP_SETTINGS_KEY}}),
        loadPromoCodes(),
    ]);
    return {config: parseShopConfig(config?.value), promoCodes};
}

const productSchema = z.object({
    id: z.string().optional(),
    name: z.string().trim().min(1, "Nom requis").max(200),
    slug: z.string().trim().max(120).optional(),
    description: z.string().trim().max(10_000),
    active: z.boolean(),
    variants: z.array(z.object({
        id: z.string().optional(),
        name: z.string().trim().max(120),
        priceCents: z.number().int().min(100, "Prix minimum : 1 €").max(1_000_000),
        stock: z.number().int().min(0).max(1_000_000).nullable(),
    })).min(1, "Au moins un prix").max(50),
});

export type ProductInput = z.input<typeof productSchema>;

export async function saveProduct(input: ProductInput): Promise<{product: AdminProduct} | {error: string}> {
    await requireShop();
    const parsed = productSchema.safeParse(input);
    if (!parsed.success) return {error: parsed.error.issues[0]?.message || "Données invalides"};
    const data = parsed.data;
    if (data.variants.length > 1 && data.variants.some(v => !v.name)) {
        return {error: "Avec plusieurs choix, chacun doit avoir un nom (taille, couleur…)."};
    }
    const slug = data.slug ? slugify(data.slug) : slugify(data.name);
    if (!isSlug(slug) || RESERVED_SLUGS.has(slug)) return {error: "Adresse de la page invalide"};
    const taken = await prisma.shopProduct.findUnique({where: {slug}, select: {id: true}});
    if (taken && taken.id !== data.id) return {error: "Un autre article a déjà cette adresse de page"};

    const id = await prisma.$transaction(async tx => {
        const fields = {name: data.name, slug, description: data.description, active: data.active};
        // A new article goes at the end of the shop; the list in the admin reorders them
        const last = data.id ? null : await tx.shopProduct.aggregate({_max: {order: true}});
        const product = data.id
            ? await tx.shopProduct.update({where: {id: data.id}, data: fields})
            : await tx.shopProduct.create({data: {...fields, order: (last?._max.order ?? -1) + 1}});
        const existing = await tx.shopProductVariant.findMany({where: {productId: product.id}, select: {id: true}});
        const keep = new Set(data.variants.flatMap(v => v.id ? [v.id] : []));
        // Past orders keep their lines: they hold the name and price as they were
        await tx.shopProductVariant.deleteMany({where: {productId: product.id, id: {in: existing.map(v => v.id).filter(v => !keep.has(v))}}});
        const known = new Set(existing.map(v => v.id));
        for (const [order, v] of data.variants.entries()) {
            const values = {name: v.name, priceCents: v.priceCents, stock: v.stock, order};
            if (v.id && known.has(v.id)) await tx.shopProductVariant.update({where: {id: v.id}, data: values});
            else await tx.shopProductVariant.create({data: {...values, productId: product.id}});
        }
        return product.id;
    });
    const product = (await loadProducts()).find(p => p.id === id)!;
    return {product};
}

async function deleteStoredFile(fileId: string) {
    try {
        await storageFetch(`/v1/files/${encodeURIComponent(fileId)}`, {method: "DELETE"});
    } catch (e) {
        console.error("[shop] photo not deleted from storage:", e instanceof Error ? e.message : e);
    }
}

/** Puts the articles in this order, in the shop as in the admin. */
export async function reorderProducts(productIds: string[]) {
    await requireShop();
    const ids = z.array(z.string().min(1).max(40)).max(500).parse(productIds);
    await prisma.$transaction(ids.map((id, order) => prisma.shopProduct.updateMany({where: {id}, data: {order}})));
    return {success: true};
}

export async function deleteProduct(id: string) {
    await requireShop();
    const images = await prisma.shopProductImage.findMany({where: {productId: id}, select: {fileId: true}});
    await prisma.shopProduct.delete({where: {id}});
    for (const {fileId} of images) await deleteStoredFile(fileId);
    return {success: true};
}

/** Attaches a photo the user just uploaded through /api/files. */
export async function addProductImage(productId: string, fileId: string) {
    const access = await requireShop();
    if (!isFileId(fileId)) return {error: "Fichier invalide"};
    const meta = await getFileMeta(fileId);
    if (!meta || meta.uploadedById !== access.userId) return {error: "Fichier introuvable"};
    if (!IMAGE_TYPES.has(meta.mime)) {
        await deleteStoredFile(fileId);
        return {error: "Seules les photos JPEG, PNG ou WebP sont acceptées"};
    }
    const count = await prisma.shopProductImage.count({where: {productId}});
    if (count >= 12) return {error: "12 photos au plus par article"};
    const image = await prisma.shopProductImage.create({data: {productId, fileId, order: count}});
    return {image};
}

export async function removeProductImage(imageId: string) {
    await requireShop();
    const image = await prisma.shopProductImage.delete({where: {id: imageId}});
    await deleteStoredFile(image.fileId);
    return {success: true};
}

/** Puts the photos of a product in this order (the first one is shown in the shop). */
export async function reorderProductImages(productId: string, imageIds: string[]) {
    await requireShop();
    await prisma.$transaction(imageIds.slice(0, 20).map((id, order) =>
        prisma.shopProductImage.updateMany({where: {id, productId}, data: {order}})));
    return {success: true};
}

export async function setImageAlt(imageId: string, alt: string) {
    await requireShop();
    await prisma.shopProductImage.update({where: {id: imageId}, data: {alt: alt.trim().slice(0, 200)}});
    return {success: true};
}

const configSchema = z.object({
    enabled: z.boolean(),
    shippingEnabled: z.boolean(),
    shippingCents: z.number().int().min(0).max(100_000),
    freeShippingFromCents: z.number().int().min(0).max(1_000_000).nullable(),
    pickupEnabled: z.boolean(),
    pickupInfo: z.string().trim().max(1000),
    notice: z.string().trim().max(1000),
    notifyEmail: z.union([z.literal(""), z.string().trim().email("E-mail invalide").max(255)]),
    donationEnabled: z.boolean(),
    donationSuggestionsCents: z.array(z.number().int().min(100, "Don proposé : 1 € au moins").max(MAX_ORDER_DONATION_CENTS)).max(4, "4 montants au plus"),
    donationMessage: z.string().trim().max(500),
});

export async function saveShopConfig(input: z.input<typeof configSchema>) {
    await requireShop();
    const parsed = configSchema.safeParse(input);
    if (!parsed.success) return {error: parsed.error.issues[0]?.message || "Données invalides"};
    if (parsed.data.enabled && !parsed.data.shippingEnabled && !parsed.data.pickupEnabled) {
        return {error: "Proposez au moins un mode de livraison pour ouvrir la boutique."};
    }
    const value = JSON.stringify(parsed.data);
    await prisma.settings.upsert({where: {key: SHOP_SETTINGS_KEY}, create: {key: SHOP_SETTINGS_KEY, value}, update: {value}});
    return {config: parseShopConfig(value)};
}

const statusSchema = z.enum(["PENDING", "PAID", "SHIPPED", "COMPLETED", "CANCELLED"]);

/**
 * Moves an order on. Cancelling a paid order puts its articles back in stock; the refund itself is
 * made in HelloAsso.
 */
export async function setOrderStatus(orderId: string, status: z.infer<typeof statusSchema>) {
    await requireShop();
    if (!statusSchema.safeParse(status).success) return {error: "Statut invalide"};
    const result = await prisma.$transaction(async tx => {
        const order = await tx.shopOrder.findUnique({where: {id: orderId}, include: {items: true}});
        if (!order) return {error: "Commande introuvable"};
        if (!NEXT_STATUSES[order.status]?.includes(status)) return {error: "Changement impossible"};
        const {count} = await tx.shopOrder.updateMany({
            where: {id: orderId, status: order.status},
            data: {status, ...(status === "SHIPPED" && !order.shippedAt ? {shippedAt: new Date()} : {})},
        });
        if (!count) return {error: "La commande vient de changer : rechargez la page"};
        if (holdsStock(order.status) && !holdsStock(status)) {
            for (const item of order.items) {
                if (!item.variantId) continue;
                await tx.shopProductVariant.updateMany({
                    where: {id: item.variantId, stock: {not: null}},
                    data: {stock: {increment: item.quantity}},
                });
            }
        }
        // An unpaid order's gift never happened
        if (status === "CANCELLED") {
            await tx.donation.updateMany({where: {shopOrderId: orderId, status: "PENDING"}, data: {status: "CANCELLED"}});
        }
        return {success: true};
    });
    // A paid order cancelled: its invoice is cancelled by a credit note (the gift, if any, stays)
    if ("success" in result && status === "CANCELLED") {
        try {
            const creditNote = await issueCreditNoteForOrder(orderId);
            if (creditNote) await emailCreditNote(creditNote.id);
        } catch (e) {
            console.error("[billing] credit note not issued or not sent:", e instanceof Error ? e.message : e);
        }
    }
    return result;
}

export async function setOrderNote(orderId: string, note: string) {
    await requireShop();
    await prisma.shopOrder.update({where: {id: orderId}, data: {internalNote: note.trim().slice(0, 5000) || null}});
    return {success: true};
}

/** Erases a finished or cancelled order and the buyer's details with it. */
export async function deleteOrder(orderId: string) {
    await requireShop();
    const {count} = await prisma.shopOrder.deleteMany({where: {id: orderId, status: {in: ["COMPLETED", "CANCELLED"]}}});
    return count ? {success: true} : {error: "Seule une commande terminée ou annulée peut être supprimée"};
}

export type AdminPromoCode = Awaited<ReturnType<typeof loadPromoCodes>>[number];

/** The codes, with how many paid orders used each. */
async function loadPromoCodes() {
    const [codes, uses] = await Promise.all([
        prisma.shopPromoCode.findMany({orderBy: {createdAt: "desc"}}),
        prisma.shopOrder.groupBy({
            by: ["promoCodeId"],
            where: {promoCodeId: {not: null}, status: {in: ["PAID", "SHIPPED", "COMPLETED"]}},
            _count: {_all: true},
        }),
    ]);
    const count = new Map(uses.map(u => [u.promoCodeId, u._count._all]));
    return codes.map(c => ({...c, uses: count.get(c.id) ?? 0}));
}

const promoSchema = z.object({
    id: z.string().optional(),
    code: z.string().max(60),
    kind: z.enum(["AMOUNT", "PERCENT"]),
    value: z.number().int().min(1),
    includesShipping: z.boolean(),
    /** Days (YYYY-MM-DD), French time: from the start of the first one to the end of the last one */
    startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    maxUses: z.number().int().min(1).max(1_000_000).nullable(),
    active: z.boolean(),
});

export type PromoInput = z.input<typeof promoSchema>;

export async function savePromoCode(input: PromoInput): Promise<{promo: AdminPromoCode} | {error: string}> {
    await requireShop();
    const parsed = promoSchema.safeParse(input);
    if (!parsed.success) return {error: "Données invalides"};
    const data = parsed.data;
    const code = normalizePromoCode(data.code);
    if (!isPromoCode(code)) return {error: "Le code : 3 à 40 lettres sans accent, chiffres, - ou _"};
    if (data.kind === "PERCENT" && data.value > 100) return {error: "Une réduction en pourcentage va de 1 à 100 %"};
    if (data.kind === "AMOUNT" && data.value > 1_000_000) return {error: "Montant trop élevé"};
    const startsAt = data.startsOn ? parisDay(data.startsOn, false) : null;
    const endsAt = data.endsOn ? parisDay(data.endsOn, true) : null;
    if (startsAt && endsAt && endsAt < startsAt) return {error: "La fin de validité est avant son début"};
    const taken = await prisma.shopPromoCode.findUnique({where: {code}, select: {id: true}});
    if (taken && taken.id !== data.id) return {error: "Ce code existe déjà"};

    const fields = {
        code, kind: data.kind, value: data.value, includesShipping: data.includesShipping,
        startsAt, endsAt, maxUses: data.maxUses, active: data.active,
    };
    const saved = data.id
        ? await prisma.shopPromoCode.update({where: {id: data.id}, data: fields})
        : await prisma.shopPromoCode.create({data: fields});
    const promo = (await loadPromoCodes()).find(p => p.id === saved.id)!;
    return {promo};
}

export async function setPromoCodeActive(id: string, active: boolean) {
    await requireShop();
    await prisma.shopPromoCode.update({where: {id}, data: {active: !!active}});
    return {success: true};
}

/** Past orders keep the code they used, as text. */
export async function deletePromoCode(id: string) {
    await requireShop();
    await prisma.shopPromoCode.delete({where: {id}});
    return {success: true};
}
