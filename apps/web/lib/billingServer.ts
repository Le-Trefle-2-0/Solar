import {readFile} from "fs/promises";
import path from "path";
import prisma from "@/lib/prisma";
import type {Prisma} from "../../../generated/prisma";
import {
    amountInWords,
    BILLING_SETTINGS_KEY,
    type BillingConfig,
    documentNumber,
    donorAddressLines,
    type InvoiceContent,
    missingForInvoices,
    missingForReceipts,
    parisYear,
    parseBillingConfig,
    RECEIPT_QUALITIES,
    type ReceiptContent,
    specimenInvoiceContent,
    specimenReceiptContent,
} from "@/lib/billing";
import {type LetterAssets, markSpecimen, renderInvoicePdf, renderReceiptPdf} from "@/lib/billingPdf";
import {getHelloAssoCheckoutIntent, isHelloAssoSandbox} from "@/lib/helloasso";
import {checkoutPaid, type CheckoutIntentState, formatPrice} from "@/lib/shop";
import {renderEmailTemplate} from "@/lib/email-template";
import {escapeHtml} from "@/lib/security/escape";
import {isFileId} from "@/lib/security/fileAccess";
import {getFileMeta, storageFetch} from "@/lib/storageClient";

/**
 * Server side of donations, invoices and tax receipts: numbering, issue, PDFs, e-mails.
 * Server components, actions and routes only.
 */

type Tx = Prisma.TransactionClient;

export const FROM = "Le Trèfle 2.0 <noreply@solar.letrefle.org>";

let letterAssets: Promise<LetterAssets> | null = null;

/** The letterhead's logo (the letter template's), read once. */
function loadLetterAssets(): Promise<LetterAssets> {
    letterAssets ??= readFile(path.join(process.cwd(), "lib", "assets", "letterhead-logo.png"))
        .then(logo => ({logo: new Uint8Array(logo)}))
        .catch(e => {
            console.error("[billing] letterhead logo unreadable:", e instanceof Error ? e.message : e);
            letterAssets = null;
            return {};
        });
    return letterAssets;
}

export async function getBillingConfig(): Promise<BillingConfig> {
    const row = await prisma.settings.findUnique({where: {key: BILLING_SETTINGS_KEY}});
    return parseBillingConfig(row?.value);
}

/** The next number of a series; the row stays locked until the transaction ends, so no gap and no twin. */
async function nextSequence(tx: Tx, key: string): Promise<number> {
    const counter = await tx.documentCounter.upsert({
        where: {key},
        create: {key, next: 2},
        update: {next: {increment: 1}},
    });
    return counter.next - 1;
}

/** Who paid, as HelloAsso knows them. */
export interface Payer {
    email?: string;
    firstName?: string;
    lastName?: string;
    address?: string;
    postalCode?: string;
    city?: string;
    country?: string;
}

export function payerOf(intent: CheckoutIntentState | null | undefined): Payer | null {
    const p = intent?.order?.payer;
    if (!p || typeof p !== "object") return null;
    const s = (v: unknown, max: number) => typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;
    return {
        email: s(p.email, 255),
        firstName: s(p.firstName, 100),
        lastName: s(p.lastName, 100),
        address: s(p.address, 255),
        postalCode: s(p.zipCode, 20),
        city: s(p.city, 120),
        country: s(p.country, 80),
    };
}

// ─── Invoices ────────────────────────────────────────────────────────────────

const orderForInvoice = {items: true, donation: true} satisfies Prisma.ShopOrderInclude;

/**
 * Issues the invoice of a paid order, once. Automatic only while invoices are enabled and the
 * association's details are complete; `manual` issues it anyway (from the admin).
 */
export async function issueInvoiceForOrder(orderId: string, {manual = false} = {}): Promise<{id: string} | {error: string}> {
    const config = await getBillingConfig();
    if (!manual && !config.invoices.enabled) return {error: "Factures désactivées"};
    const missing = missingForInvoices(config);
    if (missing.length) return {error: `Complétez d'abord dans la configuration : ${missing.join(", ")}.`};

    return prisma.$transaction(async tx => {
        const order = await tx.shopOrder.findUnique({where: {id: orderId}, include: orderForInvoice});
        if (!order || !["PAID", "SHIPPED", "COMPLETED"].includes(order.status)) return {error: "Commande non payée"};
        const existing = await tx.invoice.findFirst({where: {shopOrderId: orderId, kind: "INVOICE"}, select: {id: true}});
        if (existing) return existing;

        const issuedAt = new Date();
        const year = parisYear(issuedAt);
        const sequence = await nextSequence(tx, `invoice-${year}`);
        const number = documentNumber(config.invoices.prefix, year, sequence);
        const buyerName = `${order.firstName} ${order.lastName}`.trim();
        const addressLines = order.delivery === "SHIPPING"
            ? [order.addressLine1, order.addressLine2, `${order.postalCode ?? ""} ${order.city ?? ""}`.trim(), order.country]
                .filter((l): l is string => !!l && !!l.trim())
            : donorAddressLines(order.donation ?? {}) ?? [];
        const content: InvoiceContent = {
            kind: "INVOICE",
            number,
            issuedAt: issuedAt.toISOString(),
            seller: config.organization,
            buyer: {name: buyerName, email: order.email, addressLines},
            orderReference: order.reference,
            paidAt: order.paidAt?.toISOString() ?? null,
            lines: order.items.map(i => ({
                label: i.variantName ? `${i.productName} — ${i.variantName}` : i.productName,
                quantity: i.quantity,
                unitCents: i.unitPriceCents,
                totalCents: i.unitPriceCents * i.quantity,
            })),
            shippingLabel: order.delivery === "PICKUP" ? "Retrait sur place" : "Frais de port",
            shippingCents: order.shippingCents,
            discountLabel: order.discountCents ? `Code promo ${order.promoCode ?? ""}`.trim() : null,
            discountCents: order.discountCents,
            totalCents: order.itemsCents + order.shippingCents - order.discountCents,
            donationCents: order.donationCents,
            vatMention: config.invoices.vatMention,
            footer: config.invoices.footer,
        };
        const invoice = await tx.invoice.create({
            data: {
                kind: "INVOICE", number, year, sequence, shopOrderId: order.id,
                totalCents: content.totalCents, buyerName, content: content as unknown as Prisma.InputJsonValue, issuedAt,
            },
            select: {id: true},
        });
        return invoice;
    }, {isolationLevel: "Serializable"});
}

/** Cancels an order's invoice with a credit note, once (an order cancelled after payment). */
export async function issueCreditNoteForOrder(orderId: string): Promise<{id: string} | null> {
    const config = await getBillingConfig();
    return prisma.$transaction(async tx => {
        const invoice = await tx.invoice.findFirst({where: {shopOrderId: orderId, kind: "INVOICE"}, include: {creditNote: true}});
        if (!invoice || invoice.creditNote) return null;
        const issuedAt = new Date();
        const year = parisYear(issuedAt);
        const sequence = await nextSequence(tx, `credit-${year}`);
        const number = documentNumber(config.invoices.creditNotePrefix, year, sequence);
        const original = invoice.content as unknown as InvoiceContent;
        const content: InvoiceContent = {
            ...original,
            kind: "CREDIT_NOTE",
            number,
            issuedAt: issuedAt.toISOString(),
            creditsNumber: invoice.number,
            // The seller as it is now, the amounts as they were invoiced
            seller: config.organization,
            donationCents: 0,
            footer: config.invoices.footer,
        };
        return tx.invoice.create({
            data: {
                kind: "CREDIT_NOTE", number, year, sequence, shopOrderId: orderId, creditsId: invoice.id,
                totalCents: invoice.totalCents, buyerName: invoice.buyerName,
                content: content as unknown as Prisma.InputJsonValue, issuedAt,
            },
            select: {id: true},
        });
    }, {isolationLevel: "Serializable"});
}

export async function invoicePdf(id: string) {
    const invoice = await prisma.invoice.findUnique({where: {id}});
    if (!invoice) return null;
    return {invoice, pdf: await renderInvoicePdf(invoice.content as unknown as InvoiceContent, await loadLetterAssets())};
}

// ─── Donations and tax receipts ──────────────────────────────────────────────

/** Records a donation as paid, once, with its donor as HelloAsso knows them. Returns false if it already was. */
export async function markDonationPaid(donationId: string, helloassoOrderId: number | null, payer: Payer | null): Promise<boolean> {
    const {count} = await prisma.donation.updateMany({
        where: {id: donationId, status: "PENDING"},
        data: {
            status: "PAID",
            paidAt: new Date(),
            helloassoOrderId,
            ...(payer ? {
                email: payer.email, firstName: payer.firstName, lastName: payer.lastName,
                address: payer.address, postalCode: payer.postalCode, city: payer.city, country: payer.country,
            } : {}),
        },
    });
    return count > 0;
}

/**
 * Issues the tax receipt of a paid donation, unless it has one in force. Automatic only while
 * receipts are enabled, from the minimum amount; `manual` issues it anyway (from the admin).
 */
export async function issueReceiptForDonation(donationId: string, {manual = false} = {}): Promise<{id: string} | {error: string}> {
    const config = await getBillingConfig();
    if (!manual && !config.receipts.enabled) return {error: "Reçus fiscaux désactivés"};
    const missing = missingForReceipts(config);
    if (missing.length) return {error: `Complétez d'abord dans la configuration : ${missing.join(", ")}.`};

    return prisma.$transaction(async tx => {
        const donation = await tx.donation.findUnique({where: {id: donationId}, include: {receipts: {where: {cancelledAt: null}}}});
        if (!donation || donation.status !== "PAID" || !donation.paidAt) return {error: "Don non payé"};
        if (donation.receipts.length) return {id: donation.receipts[0].id};
        if (!manual && donation.amountCents < config.receipts.minimumCents) return {error: "Sous le montant minimum"};
        const addressLines = donorAddressLines(donation);
        const donorName = `${donation.firstName ?? ""} ${donation.lastName ?? ""}`.trim();
        if (!addressLines || !donorName) return {error: "Le nom ou l'adresse complète du donateur manque : complétez-les avant d'émettre le reçu."};

        const issuedAt = new Date();
        const year = parisYear(issuedAt);
        const sequence = await nextSequence(tx, `receipt-${year}`);
        const number = documentNumber(config.receipts.prefix, year, sequence);
        const content: ReceiptContent = {
            number,
            issuedAt: issuedAt.toISOString(),
            organization: config.organization,
            quality: RECEIPT_QUALITIES[config.receipts.quality],
            qualityDetail: config.receipts.qualityDetail,
            articles: config.receipts.articles,
            donor: {name: donorName, addressLines},
            amountCents: donation.amountCents,
            amountInWords: amountInWords(donation.amountCents),
            paidAt: donation.paidAt.toISOString(),
            form: "Déclaration de don manuel",
            nature: "Numéraire",
            method: "Carte bancaire (paiement en ligne via HelloAsso)",
            signatoryName: config.receipts.signatoryName,
            signatoryTitle: config.receipts.signatoryTitle,
            signatoryEmail: config.receipts.signatoryEmail,
            letter: config.receipts.letter,
            signatureFileId: config.receipts.signatureFileId,
        };
        return tx.taxReceipt.create({
            data: {
                number, year, sequence, donationId, amountCents: donation.amountCents, donorName,
                content: content as unknown as Prisma.InputJsonValue, issuedAt,
            },
            select: {id: true},
        });
    }, {isolationLevel: "Serializable"});
}

/** The signature image a receipt names, if it can still be read. */
async function signatureImage(fileId: string | null): Promise<{bytes: Uint8Array; mime: string} | null> {
    if (!fileId || !isFileId(fileId)) return null;
    try {
        const meta = await getFileMeta(fileId);
        if (!meta || !["image/png", "image/jpeg"].includes(meta.mime)) return null;
        const res = await storageFetch(`/v1/files/${encodeURIComponent(fileId)}`);
        if (!res.ok) return null;
        return {bytes: new Uint8Array(await res.arrayBuffer()), mime: meta.mime};
    } catch {
        return null;
    }
}

export async function receiptPdf(id: string) {
    const receipt = await prisma.taxReceipt.findUnique({where: {id}});
    if (!receipt) return null;
    const content = receipt.content as unknown as ReceiptContent;
    return {receipt, pdf: await renderReceiptPdf(content, await signatureImage(content.signatureFileId), await loadLetterAssets())};
}

/**
 * A specimen invoice or receipt from a configuration being edited (unsaved changes included), with
 * the saved signature. Made-up buyer, stamped "SPÉCIMEN"; nothing is numbered or stored.
 */
export async function specimenPdf(kind: "invoice" | "receipt", draft: unknown): Promise<Uint8Array> {
    const saved = await getBillingConfig();
    const config = parseBillingConfig(JSON.stringify(draft ?? {}));
    config.receipts.signatureFileId = saved.receipts.signatureFileId;
    const assets = await loadLetterAssets();
    const pdf = kind === "invoice"
        ? await renderInvoicePdf(specimenInvoiceContent(config), assets)
        : await renderReceiptPdf(specimenReceiptContent(config), await signatureImage(config.receipts.signatureFileId), assets);
    return markSpecimen(pdf);
}

/** A PDF as an e-mail attachment. */
const attachment = (filename: string, pdf: Uint8Array) => ({filename, content: Buffer.from(pdf)});

/** PDFs to attach to an order's confirmation: its invoice and the receipt of its donation, as configured. */
export async function orderAttachments(orderId: string) {
    const config = await getBillingConfig();
    const files: {filename: string; content: Buffer}[] = [];
    const sent: {invoices: string[]; receipts: string[]} = {invoices: [], receipts: []};
    if (config.invoices.sendByEmail) {
        const invoice = await prisma.invoice.findFirst({where: {shopOrderId: orderId, kind: "INVOICE"}, select: {id: true}});
        const doc = invoice && await invoicePdf(invoice.id);
        if (doc) {
            files.push(attachment(`Facture ${doc.invoice.number}.pdf`, doc.pdf));
            sent.invoices.push(doc.invoice.id);
        }
    }
    if (config.receipts.sendByEmail) {
        const receipt = await prisma.taxReceipt.findFirst({
            where: {donation: {shopOrderId: orderId}, cancelledAt: null}, select: {id: true},
        });
        const doc = receipt && await receiptPdf(receipt.id);
        if (doc) {
            files.push(attachment(`Reçu fiscal ${doc.receipt.number}.pdf`, doc.pdf));
            sent.receipts.push(doc.receipt.id);
        }
    }
    return {files, sent};
}

/** Notes which documents left by e-mail. */
export async function markDocumentsSent(sent: {invoices: string[]; receipts: string[]}) {
    const now = new Date();
    if (sent.invoices.length) await prisma.invoice.updateMany({where: {id: {in: sent.invoices}}, data: {emailedAt: now}});
    if (sent.receipts.length) await prisma.taxReceipt.updateMany({where: {id: {in: sent.receipts}}, data: {emailedAt: now}});
}

/** E-mails a receipt to its donor (a gift from the donation page, or a receipt issued later). */
export async function emailReceipt(receiptId: string): Promise<boolean> {
    if (!process.env.RESEND_API_KEY) return false;
    const receipt = await prisma.taxReceipt.findUnique({where: {id: receiptId}, include: {donation: true}});
    const email = receipt?.donation?.email;
    if (!receipt || receipt.cancelledAt || !email) return false;
    const doc = await receiptPdf(receipt.id);
    if (!doc) return false;
    const config = await getBillingConfig();
    const {getResendClient} = await import("@/lib/resend");
    const {html} = renderEmailTemplate({
        title: "Merci pour votre don",
        content: `<p>Bonjour ${escapeHtml(receipt.donation?.firstName ?? "")},</p>`
            + `<p>Merci pour votre don de ${formatPrice(receipt.amountCents)} au Trèfle 2.0 : il nous aide à garder l'écoute gratuite et anonyme.</p>`
            + `<p>Vous trouverez en pièce jointe votre reçu fiscal n° ${escapeHtml(receipt.number)}, à conserver pour votre déclaration de revenus.</p>`,
    });
    await getResendClient().emails.send({
        from: FROM,
        to: email,
        ...(config.organization.email ? {replyTo: config.organization.email} : {}),
        subject: `Votre reçu fiscal ${receipt.number} — Le Trèfle 2.0`,
        html,
        attachments: [attachment(`Reçu fiscal ${receipt.number}.pdf`, doc.pdf)],
    });
    await prisma.taxReceipt.update({where: {id: receipt.id}, data: {emailedAt: new Date()}});
    return true;
}

/** E-mails a credit note to the buyer, when they were e-mailed the invoice it cancels. */
export async function emailCreditNote(creditNoteId: string): Promise<boolean> {
    if (!process.env.RESEND_API_KEY) return false;
    const creditNote = await prisma.invoice.findUnique({
        where: {id: creditNoteId},
        include: {credits: {select: {number: true, emailedAt: true}}, shopOrder: {select: {email: true, firstName: true, reference: true}}},
    });
    const order = creditNote?.shopOrder;
    if (!creditNote || creditNote.kind !== "CREDIT_NOTE" || !creditNote.credits?.emailedAt || !order?.email) return false;
    const doc = await invoicePdf(creditNote.id);
    if (!doc) return false;
    const config = await getBillingConfig();
    const {getResendClient} = await import("@/lib/resend");
    const {html} = renderEmailTemplate({
        title: "Commande annulée",
        content: `<p>Bonjour ${escapeHtml(order.firstName)},</p>`
            + `<p>Votre commande ${escapeHtml(order.reference)} est annulée. Vous trouverez en pièce jointe l'avoir n° ${escapeHtml(creditNote.number)}, qui annule la facture n° ${escapeHtml(creditNote.credits.number)}.</p>`
            + `<p>Le remboursement est effectué sur le moyen de paiement utilisé lors de la commande.</p>`,
    });
    await getResendClient().emails.send({
        from: FROM,
        to: order.email,
        ...(config.organization.email ? {replyTo: config.organization.email} : {}),
        subject: `Commande ${order.reference} annulée — Le Trèfle 2.0`,
        html,
        attachments: [attachment(`Avoir ${creditNote.number}.pdf`, doc.pdf)],
    });
    await prisma.invoice.update({where: {id: creditNote.id}, data: {emailedAt: new Date()}});
    return true;
}

/** After a donation from the donation page is paid: its receipt, issued and sent as configured. */
async function afterDirectDonation(donationId: string) {
    const config = await getBillingConfig();
    const result = await issueReceiptForDonation(donationId);
    if ("id" in result && config.receipts.sendByEmail) await emailReceipt(result.id);
}

/**
 * Asks HelloAsso whether a donation from the donation page was paid, and records it once (then its
 * receipt). Safe to call again and from several places at once.
 */
export async function confirmDonationPayment(donationId: string): Promise<"paid" | "pending" | "unknown"> {
    const donation = await prisma.donation.findUnique({where: {id: donationId}});
    if (!donation || donation.source !== "DIRECT") return "unknown";
    if (donation.status !== "PENDING") return donation.status === "PAID" ? "paid" : "unknown";
    if (!donation.helloassoIntentId) return "pending";
    let intent;
    try {
        intent = await getHelloAssoCheckoutIntent(donation.helloassoIntentId);
    } catch (e) {
        console.error("[donations] could not read the checkout from HelloAsso:", e instanceof Error ? e.message : e);
        return "pending";
    }
    const result = checkoutPaid(intent, donation.amountCents, isHelloAssoSandbox());
    if (!result.paid) return "pending";
    if (await markDonationPaid(donation.id, result.helloassoOrderId, payerOf(intent))) {
        await afterDirectDonation(donation.id).catch(e =>
            console.error("[donations] receipt not issued:", e instanceof Error ? e.message : e));
    }
    return "paid";
}

/** Unpaid donations sent to HelloAsso lately, checked again (a lost notification, a closed tab). */
export async function reconcilePendingDonations(maxAgeMs = 48 * 60 * 60 * 1000, limit = 20): Promise<number> {
    const pending = await prisma.donation.findMany({
        where: {status: "PENDING", source: "DIRECT", helloassoIntentId: {not: null}, createdAt: {gt: new Date(Date.now() - maxAgeMs)}},
        select: {id: true},
        orderBy: {createdAt: "desc"},
        take: limit,
    });
    let paid = 0;
    for (const {id} of pending) if (await confirmDonationPayment(id) === "paid") paid++;
    return paid;
}
