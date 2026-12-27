"use server";

import {z} from "zod";
import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {
    BILLING_SETTINGS_KEY,
    isDocumentPrefix,
    parseBillingConfig,
    RECEIPT_ARTICLES,
    RECEIPT_QUALITIES,
} from "@/lib/billing";
import {type DonorUpdate, emailReceipt, getBillingConfig, issueInvoiceForOrder, issueReceiptForDonation, replaceReceipt} from "@/lib/billingServer";
import {companySchema} from "@/lib/company";
import {isFileId} from "@/lib/security/fileAccess";
import {getFileMeta, storageFetch} from "@/lib/storageClient";

/** Donations, invoices and tax receipts (Solar > Dons et factures, and their configuration): finance.manage only. */
async function requireFinance() {
    const access = await getAccess();
    if (!access || !can(access.permissions, "finance.manage")) throw new Error("Forbidden");
    return access;
}

// ─── Configuration ───────────────────────────────────────────────────────────

const line = (max: number) => z.string().trim().max(max);
const prefix = z.string().trim().toUpperCase().refine(isDocumentPrefix, "Préfixe : 1 à 6 lettres ou chiffres");

const configSchema = z.object({
    organization: z.object({
        name: line(200).min(1, "Nom de l'association requis"),
        tagline: line(200),
        legalForm: line(120),
        address: line(500),
        postalCode: line(20),
        city: line(120),
        siret: line(20),
        rna: line(20),
        purpose: line(1000),
        email: z.union([z.literal(""), z.string().trim().email("E-mail invalide").max(255)]),
        website: line(255),
    }),
    invoices: z.object({
        enabled: z.boolean(),
        prefix,
        creditNotePrefix: prefix,
        vatMention: line(300),
        footer: line(1000),
        sendByEmail: z.boolean(),
    }),
    receipts: z.object({
        enabled: z.boolean(),
        prefix,
        quality: z.enum(Object.keys(RECEIPT_QUALITIES) as [keyof typeof RECEIPT_QUALITIES]),
        qualityDetail: line(300),
        articles: z.array(z.enum(Object.keys(RECEIPT_ARTICLES) as [keyof typeof RECEIPT_ARTICLES])).min(1, "Cochez au moins un article"),
        signatoryName: line(120),
        signatoryTitle: line(120),
        signatoryEmail: z.union([z.literal(""), z.string().trim().email("E-mail du signataire invalide").max(255)]),
        letter: z.string().trim().max(3000),
        minimumCents: z.number().int().min(0).max(1_000_000),
        sendByEmail: z.boolean(),
    }),
});

export type BillingConfigInput = z.input<typeof configSchema>;

export async function saveBillingConfig(input: BillingConfigInput) {
    await requireFinance();
    const parsed = configSchema.safeParse(input);
    if (!parsed.success) return {error: parsed.error.issues[0]?.message || "Données invalides"};
    const current = await getBillingConfig();
    const data = parsed.data;
    if (data.invoices.prefix === data.invoices.creditNotePrefix) return {error: "Factures et avoirs ont besoin de préfixes différents"};
    // The signature is changed on its own (an upload)
    const value = JSON.stringify({...data, receipts: {...data.receipts, signatureFileId: current.receipts.signatureFileId}});
    await prisma.settings.upsert({where: {key: BILLING_SETTINGS_KEY}, create: {key: BILLING_SETTINGS_KEY, value}, update: {value}});
    return {config: parseBillingConfig(value)};
}

/** Sets (or removes, with null) the signature image printed on receipts: PNG or JPEG. */
export async function setReceiptSignature(fileId: string | null) {
    const access = await requireFinance();
    if (fileId !== null) {
        if (!isFileId(fileId)) return {error: "Fichier invalide"};
        const meta = await getFileMeta(fileId);
        if (!meta || meta.uploadedById !== access.userId) return {error: "Fichier introuvable"};
        if (!["image/png", "image/jpeg"].includes(meta.mime)) {
            await storageFetch(`/v1/files/${encodeURIComponent(fileId)}`, {method: "DELETE"}).catch(() => {});
            return {error: "La signature doit être une image PNG ou JPEG"};
        }
    }
    const config = await getBillingConfig();
    const value = JSON.stringify({...config, receipts: {...config.receipts, signatureFileId: fileId}});
    await prisma.settings.upsert({where: {key: BILLING_SETTINGS_KEY}, create: {key: BILLING_SETTINGS_KEY, value}, update: {value}});
    // Receipts already issued name the old image: it is kept
    return {config: parseBillingConfig(value)};
}

// ─── Lists ───────────────────────────────────────────────────────────────────

const yearRange = (year: number) => ({gte: new Date(Date.UTC(year - 1, 11, 31, 22)), lt: new Date(Date.UTC(year, 11, 31, 22))});

async function loadDonations(year: number) {
    const donations = await prisma.donation.findMany({
        where: {status: "PAID", paidAt: yearRange(year)},
        orderBy: {paidAt: "desc"},
        include: {
            receipts: {orderBy: {issuedAt: "desc"}, select: {id: true, number: true, issuedAt: true, emailedAt: true, cancelledAt: true, cancelReason: true}},
            shopOrder: {select: {reference: true}},
        },
        take: 2000,
    });
    return donations.map(d => ({
        id: d.id,
        amountCents: d.amountCents,
        recurring: d.recurring,
        source: d.source,
        paidAt: d.paidAt!,
        email: d.email,
        firstName: d.firstName,
        lastName: d.lastName,
        companyName: d.companyName,
        companyLegalForm: d.companyLegalForm,
        companyNumber: d.companyNumber,
        address: d.address,
        postalCode: d.postalCode,
        city: d.city,
        country: d.country,
        orderReference: d.shopOrder?.reference ?? null,
        receipts: d.receipts,
    }));
}

async function loadInvoices(year: number) {
    return prisma.invoice.findMany({
        where: {issuedAt: yearRange(year)},
        orderBy: [{issuedAt: "desc"}],
        select: {
            id: true, kind: true, number: true, totalCents: true, buyerName: true, issuedAt: true, emailedAt: true,
            shopOrder: {select: {reference: true}},
            credits: {select: {number: true}},
            creditNote: {select: {number: true}},
        },
        take: 2000,
    });
}

/** Paid orders without an invoice (paid before invoices were on, or while details were missing). */
async function loadOrdersToInvoice() {
    return prisma.shopOrder.findMany({
        where: {status: {in: ["PAID", "SHIPPED", "COMPLETED"]}, invoices: {none: {}}},
        orderBy: {paidAt: "desc"},
        select: {id: true, reference: true, firstName: true, lastName: true, totalCents: true, donationCents: true, paidAt: true},
        take: 200,
    });
}

export type AdminDonation = Awaited<ReturnType<typeof loadDonations>>[number];
export type AdminInvoice = Awaited<ReturnType<typeof loadInvoices>>[number];
export type OrderToInvoice = Awaited<ReturnType<typeof loadOrdersToInvoice>>[number];

export async function getFinanceData(year: number) {
    await requireFinance();
    const y = Number.isInteger(year) && year > 2000 && year < 3000 ? year : new Date().getFullYear();
    const [donations, invoices, toInvoice, config, years] = await Promise.all([
        loadDonations(y),
        loadInvoices(y),
        loadOrdersToInvoice(),
        getBillingConfig(),
        prisma.donation.findFirst({where: {status: "PAID"}, orderBy: {paidAt: "asc"}, select: {paidAt: true}}),
    ]);
    const first = Math.min(years?.paidAt?.getFullYear() ?? y, y);
    const current = new Date().getFullYear();
    return {
        year: y,
        years: Array.from({length: current - first + 1}, (_, i) => current - i),
        donations,
        invoices,
        toInvoice,
        receiptsEnabled: config.receipts.enabled,
        invoicesEnabled: config.invoices.enabled,
    };
}

// ─── Actions ─────────────────────────────────────────────────────────────────

const donorEmail = z.union([z.literal(""), z.string().trim().email("E-mail invalide").max(255)]);

/** A person, or a company with the person who gave for it. */
const donorSchema = z.discriminatedUnion("kind", [
    z.object({
        kind: z.literal("person"),
        firstName: line(100).min(1, "Prénom requis"),
        lastName: line(100).min(1, "Nom requis"),
        email: donorEmail,
        address: line(255).min(1, "Adresse requise"),
        postalCode: line(20).min(1, "Code postal requis"),
        city: line(120).min(1, "Ville requise"),
        country: line(80),
    }),
    z.object({kind: z.literal("company"), firstName: line(100), lastName: line(100), email: donorEmail, company: companySchema}),
]);

export type DonorInput = z.input<typeof donorSchema>;

function donorFields(donor: z.output<typeof donorSchema>): DonorUpdate {
    const person = {firstName: donor.firstName || null, lastName: donor.lastName || null, email: donor.email || null};
    if (donor.kind === "person") {
        return {
            ...person, companyName: null, companyLegalForm: null, companyNumber: null,
            address: donor.address, postalCode: donor.postalCode, city: donor.city, country: donor.country || null,
        };
    }
    const c = donor.company;
    return {
        ...person, companyName: c.name, companyLegalForm: c.legalForm, companyNumber: c.number || null,
        address: c.address, postalCode: c.postalCode, city: c.city, country: c.country || null,
    };
}

/** Completes or corrects a donor's details; a receipt already in force keeps what it says. */
export async function updateDonor(donationId: string, input: DonorInput) {
    await requireFinance();
    const parsed = donorSchema.safeParse(input);
    if (!parsed.success) return {error: parsed.error.issues[0]?.message || "Données invalides"};
    await prisma.donation.update({where: {id: donationId}, data: donorFields(parsed.data)});
    return {success: true};
}

/** Corrects a receipt in force: it is cancelled and a new one, with the donor given, replaces it. */
export async function reissueReceipt(receiptId: string, input: DonorInput, reason: string, send: boolean) {
    await requireFinance();
    const parsed = donorSchema.safeParse(input);
    if (!parsed.success) return {error: parsed.error.issues[0]?.message || "Données invalides"};
    const why = reason.trim().slice(0, 200);
    if (!why) return {error: "Indiquez le motif de la modification"};
    const result = await replaceReceipt(receiptId, donorFields(parsed.data), why);
    if ("error" in result) return result;
    const sent = send ? await emailReceipt(result.id).catch(() => false) : false;
    return {success: true, number: result.number, sent};
}

/** Issues a donation's receipt by hand (whatever the automatic settings), and sends it if asked. */
export async function issueReceipt(donationId: string, send: boolean) {
    await requireFinance();
    const result = await issueReceiptForDonation(donationId, {manual: true});
    if ("error" in result) return result;
    const sent = send ? await emailReceipt(result.id).catch(() => false) : false;
    return {success: true, sent};
}

export async function resendReceipt(receiptId: string) {
    await requireFinance();
    const sent = await emailReceipt(receiptId).catch(() => false);
    return sent ? {success: true} : {error: "Le reçu n'a pas pu être envoyé (pas d'adresse e-mail, ou reçu annulé)."};
}

/** Cancels a receipt (it keeps its number); a corrected one can be issued afterwards. */
export async function cancelReceipt(receiptId: string, reason: string) {
    await requireFinance();
    const why = reason.trim().slice(0, 255);
    if (!why) return {error: "Indiquez le motif de l'annulation"};
    const {count} = await prisma.taxReceipt.updateMany({where: {id: receiptId, cancelledAt: null}, data: {cancelledAt: new Date(), cancelReason: why}});
    return count ? {success: true} : {error: "Ce reçu est déjà annulé"};
}

export async function issueInvoice(orderId: string) {
    await requireFinance();
    return issueInvoiceForOrder(orderId, {manual: true});
}
