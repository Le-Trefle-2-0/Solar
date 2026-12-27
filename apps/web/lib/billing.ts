/**
 * Invoices of the shop and tax receipts of donations: pure rules and settings, shared by the
 * pages, the actions and the PDFs. Nothing here reads the database.
 */

import {companyNumberLabel, isFrance} from "./company";

/** Settings key of the documents' configuration (JSON). */
export const BILLING_SETTINGS_KEY = "billing_config";

/** How the association is described on a tax receipt (the boxes of form Cerfa 11580). */
export const RECEIPT_QUALITIES = {
    general_interest: "Œuvre ou organisme d'intérêt général",
    public_utility: "Association ou fondation reconnue d'utilité publique",
    aid: "Organisme fournissant gratuitement une aide alimentaire ou des soins médicaux à des personnes en difficulté, ou favorisant leur logement",
    other: "Autre organisme",
} as const;
export type ReceiptQuality = keyof typeof RECEIPT_QUALITIES;

/** The articles of the Code général des impôts a receipt may cite. */
export const RECEIPT_ARTICLES = {
    "200": "200 du CGI (impôt sur le revenu)",
    "238 bis": "238 bis du CGI (impôt sur les sociétés)",
    "978": "978 du CGI (impôt sur la fortune immobilière)",
} as const;
export type ReceiptArticle = keyof typeof RECEIPT_ARTICLES;

export interface BillingConfig {
    organization: {
        name: string;
        /** Under the name in the letterhead: "Association de soutien moral & écoute active" */
        tagline: string;
        /** "Association loi 1901", after the name in the letterhead and the footer */
        legalForm: string;
        /** Street, possibly on several lines */
        address: string;
        postalCode: string;
        city: string;
        /** SIREN or SIRET (optional) */
        siret: string;
        /** RNA number, W… (optional) */
        rna: string;
        /** The association's purpose, as on its statutes (printed on receipts) */
        purpose: string;
        email: string;
        website: string;
    };
    invoices: {
        /** An invoice is issued for every paid shop order */
        enabled: boolean;
        prefix: string;
        creditNotePrefix: string;
        /** The VAT line: the association is not liable, or why it is exempt */
        vatMention: string;
        /** Printed at the bottom (optional) */
        footer: string;
        /** Attached to the buyer's confirmation e-mail */
        sendByEmail: boolean;
    };
    receipts: {
        /** A tax receipt is issued for every paid donation */
        enabled: boolean;
        prefix: string;
        quality: ReceiptQuality;
        /** Decree of public utility, or the kind of "other" organisation */
        qualityDetail: string;
        articles: ReceiptArticle[];
        signatoryName: string;
        signatoryTitle: string;
        /** Printed under the signatory (optional) */
        signatoryEmail: string;
        /** The letter above the receipt, a blank line between paragraphs */
        letter: string;
        /** Stored image of the signature (optional) */
        signatureFileId: string | null;
        /** Gifts below this amount get no receipt automatically (cents, 0: all) */
        minimumCents: number;
        sendByEmail: boolean;
    };
}

export const DEFAULT_RECEIPT_LETTER = "Nous avons bien reçu votre don et vous en remercions chaleureusement. Votre soutien nous permet "
    + "de garder notre écoute gratuite, anonyme et ouverte à toutes et tous.\n\n"
    + "Vous trouverez ci-dessous votre reçu fiscal, à conserver pour votre déclaration d'impôts.";

export const DEFAULT_BILLING_CONFIG: BillingConfig = {
    organization: {
        name: "Le Trèfle 2.0",
        tagline: "Association de soutien moral & écoute active",
        legalForm: "Association loi 1901",
        address: "",
        postalCode: "",
        city: "",
        siret: "",
        rna: "",
        purpose: "",
        email: "",
        website: "",
    },
    invoices: {
        enabled: false,
        prefix: "F",
        creditNotePrefix: "AV",
        vatMention: "TVA non applicable, article 293 B du CGI",
        footer: "",
        sendByEmail: true,
    },
    receipts: {
        enabled: false,
        prefix: "RF",
        quality: "general_interest",
        qualityDetail: "",
        articles: ["200"],
        signatoryName: "",
        signatoryTitle: "",
        signatoryEmail: "",
        letter: DEFAULT_RECEIPT_LETTER,
        signatureFileId: null,
        minimumCents: 0,
        sendByEmail: true,
    },
};

const record = (v: unknown): Record<string, unknown> =>
    v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const text = (v: unknown, max: number, fallback = "") => typeof v === "string" ? v.slice(0, max) : fallback;
const bool = (v: unknown, fallback: boolean) => typeof v === "boolean" ? v : fallback;
export const isDocumentPrefix = (v: string) => /^[A-Z0-9]{1,6}$/.test(v);
const prefix = (v: unknown, fallback: string) => typeof v === "string" && isDocumentPrefix(v) ? v : fallback;

/** The stored configuration, with defaults for anything missing or malformed (documents off). */
export function parseBillingConfig(raw: string | null | undefined): BillingConfig {
    let data: Record<string, unknown> = {};
    try {
        data = record(raw ? JSON.parse(raw) : {});
    } catch {
        // Malformed: the defaults
    }
    const o = record(data.organization), i = record(data.invoices), r = record(data.receipts);
    const d = DEFAULT_BILLING_CONFIG;
    const articles = Array.isArray(r.articles)
        ? Object.keys(RECEIPT_ARTICLES).filter(a => (r.articles as unknown[]).includes(a)) as ReceiptArticle[]
        : d.receipts.articles;
    return {
        organization: {
            name: text(o.name, 200, d.organization.name),
            tagline: text(o.tagline, 200, d.organization.tagline),
            legalForm: text(o.legalForm, 120, d.organization.legalForm),
            address: text(o.address, 500),
            postalCode: text(o.postalCode, 20),
            city: text(o.city, 120),
            siret: text(o.siret, 20),
            rna: text(o.rna, 20),
            purpose: text(o.purpose, 1000),
            email: text(o.email, 255),
            website: text(o.website, 255),
        },
        invoices: {
            enabled: bool(i.enabled, d.invoices.enabled),
            prefix: prefix(i.prefix, d.invoices.prefix),
            creditNotePrefix: prefix(i.creditNotePrefix, d.invoices.creditNotePrefix),
            vatMention: text(i.vatMention, 300, d.invoices.vatMention),
            footer: text(i.footer, 1000),
            sendByEmail: bool(i.sendByEmail, d.invoices.sendByEmail),
        },
        receipts: {
            enabled: bool(r.enabled, d.receipts.enabled),
            prefix: prefix(r.prefix, d.receipts.prefix),
            quality: typeof r.quality === "string" && r.quality in RECEIPT_QUALITIES ? r.quality as ReceiptQuality : d.receipts.quality,
            qualityDetail: text(r.qualityDetail, 300),
            articles: articles.length ? articles : d.receipts.articles,
            signatoryName: text(r.signatoryName, 120),
            signatoryTitle: text(r.signatoryTitle, 120),
            signatoryEmail: text(r.signatoryEmail, 255),
            letter: text(r.letter, 3000, d.receipts.letter),
            signatureFileId: typeof r.signatureFileId === "string" && r.signatureFileId ? r.signatureFileId.slice(0, 64) : null,
            minimumCents: typeof r.minimumCents === "number" && Number.isInteger(r.minimumCents) && r.minimumCents >= 0
                ? Math.min(r.minimumCents, 1_000_000) : 0,
            sendByEmail: bool(r.sendByEmail, d.receipts.sendByEmail),
        },
    };
}

/** What still keeps documents from being complete, in the configuration's words. */
export function missingForInvoices(config: BillingConfig): string[] {
    const o = config.organization;
    const missing: string[] = [];
    if (!o.name.trim()) missing.push("le nom de l'association");
    if (!o.address.trim() || !o.postalCode.trim() || !o.city.trim()) missing.push("son adresse");
    if (!config.invoices.vatMention.trim()) missing.push("la mention de TVA");
    return missing;
}

export function missingForReceipts(config: BillingConfig): string[] {
    const missing = missingForInvoices(config).filter(m => m !== "la mention de TVA");
    if (!config.organization.purpose.trim()) missing.push("l'objet de l'association");
    if (!config.receipts.signatoryName.trim() || !config.receipts.signatoryTitle.trim()) missing.push("le nom et la qualité du signataire");
    if ((config.receipts.quality === "public_utility" || config.receipts.quality === "other") && !config.receipts.qualityDetail.trim()) {
        missing.push(config.receipts.quality === "other" ? "la nature de l'organisme" : "le décret de reconnaissance d'utilité publique");
    }
    return missing;
}

/** "F-2026-0007" */
export const documentNumber = (prefix: string, year: number, sequence: number) =>
    `${prefix}-${year}-${String(sequence).padStart(4, "0")}`;

/** The year a document belongs to, in Paris time. */
export const parisYear = (date: Date) =>
    Number(new Intl.DateTimeFormat("fr-FR", {timeZone: "Europe/Paris", year: "numeric"}).format(date));

const UNITS = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix",
    "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf"];
const TENS = ["", "", "vingt", "trente", "quarante", "cinquante", "soixante", "soixante", "quatre-vingt", "quatre-vingt"];

/** 0–99 in words; "quatre-vingts" takes its s only when nothing follows. */
function belowHundred(n: number, last: boolean): string {
    if (n < 20) return UNITS[n];
    const ten = Math.floor(n / 10), unit = n % 10;
    if (ten === 7 || ten === 9) {
        const rest = 10 + unit;
        return `${TENS[ten]}${ten === 7 && unit === 1 ? " et " : "-"}${UNITS[rest]}`;
    }
    if (unit === 0) return ten === 8 && last ? "quatre-vingts" : TENS[ten];
    if (unit === 1 && ten !== 8) return `${TENS[ten]} et un`;
    return `${TENS[ten]}-${UNITS[unit]}`;
}

/** 0–999 in words; "cents" takes its s only when nothing follows. */
function belowThousand(n: number, last: boolean): string {
    const hundred = Math.floor(n / 100), rest = n % 100;
    const parts: string[] = [];
    if (hundred) parts.push(hundred === 1 ? "cent" : `${UNITS[hundred]} cent${rest === 0 && last ? "s" : ""}`);
    if (rest || !hundred) parts.push(belowHundred(rest, last));
    return parts.join(" ");
}

/** A whole number in French words (traditional spelling), up to 999 999 999. */
export function numberInWords(n: number): string {
    if (!Number.isInteger(n) || n < 0 || n > 999_999_999) throw new RangeError("numberInWords: 0 to 999 999 999");
    if (n === 0) return "zéro";
    const millions = Math.floor(n / 1_000_000), thousands = Math.floor(n / 1000) % 1000, rest = n % 1000;
    const parts: string[] = [];
    if (millions) parts.push(`${belowThousand(millions, false)} million${millions > 1 ? "s" : ""}`);
    if (thousands) parts.push(thousands === 1 ? "mille" : `${belowThousand(thousands, false)} mille`);
    if (rest) parts.push(belowThousand(rest, true));
    return parts.join(" ");
}

/** "cent vingt euros et cinquante centimes" */
export function amountInWords(cents: number): string {
    const euros = Math.floor(cents / 100), centimes = cents % 100;
    const e = `${numberInWords(euros)} euro${euros > 1 ? "s" : ""}`;
    // "un million d'euros": de before euros after million(s) alone
    const euroPart = euros >= 1_000_000 && euros % 1_000_000 === 0 ? e.replace(/ euros$/, " d'euros") : e;
    return centimes ? `${euroPart} et ${numberInWords(centimes)} centime${centimes > 1 ? "s" : ""}` : euroPart;
}

/** The company a document is made out to, besides its name and address */
export interface DocumentCompany {
    legalForm: string;
    /** SIREN or SIRET, digits only; empty for a company abroad */
    number: string;
}

/** "SAS", "SIREN : 732 829 320": what is printed about a company besides its name and address. */
export const companyLines = (c: DocumentCompany | undefined): string[] =>
    c ? [c.legalForm, c.number && companyNumberLabel(c.number)].filter(Boolean) : [];

/** What an invoice says, frozen when it is issued. */
export interface InvoiceContent {
    kind: "INVOICE" | "CREDIT_NOTE";
    number: string;
    issuedAt: string;
    /** For a credit note: the invoice it cancels */
    creditsNumber?: string;
    seller: BillingConfig["organization"];
    buyer: {
        name: string;
        email: string;
        addressLines: string[];
        /** Bought in the name of a company: `name` and `addressLines` are the company's */
        company?: DocumentCompany;
        /** The person who ordered for the company */
        contact?: string;
    };
    /** Where the articles go, when it is not the buyer's address (companies) */
    deliveryLines?: string[];
    orderReference: string;
    paidAt: string | null;
    lines: {label: string; quantity: number; unitCents: number; totalCents: number}[];
    shippingLabel: string;
    shippingCents: number;
    discountLabel: string | null;
    discountCents: number;
    totalCents: number;
    /** A donation paid with the order: not invoiced, mentioned only */
    donationCents: number;
    vatMention: string;
    footer: string;
}

/** What a tax receipt says, frozen when it is issued. */
export interface ReceiptContent {
    number: string;
    /** The cancelled receipt this one replaces */
    replacesNumber?: string;
    issuedAt: string;
    organization: BillingConfig["organization"];
    quality: string;
    qualityDetail: string;
    articles: ReceiptArticle[];
    /** With `company`, the receipt is the companies' one (Cerfa 16216, article 238 bis) */
    donor: {name: string; addressLines: string[]; company?: DocumentCompany};
    amountCents: number;
    amountInWords: string;
    /** When the gift was paid */
    paidAt: string;
    form: string;
    nature: string;
    method: string;
    signatoryName: string;
    signatoryTitle: string;
    /** Absent from receipts issued before the letter layout */
    signatoryEmail?: string;
    letter?: string;
    signatureFileId: string | null;
}

/** A donor's address can go on a receipt only when complete. */
export function donorAddressLines(d: {address?: string | null; postalCode?: string | null; city?: string | null; country?: string | null}): string[] | null {
    if (!d.address?.trim() || !d.postalCode?.trim() || !d.city?.trim()) return null;
    const country = d.country?.trim();
    const lines = [d.address.trim(), `${d.postalCode.trim()} ${d.city.trim()}`];
    // HelloAsso gives ISO codes ("FRA"): France is not repeated
    if (country && !isFrance(country)) lines.push(country);
    return lines;
}

/** A donation's donor as stored; with a company name, the donor is the company. */
export interface DonorDetails {
    firstName?: string | null;
    lastName?: string | null;
    companyName?: string | null;
    companyLegalForm?: string | null;
    companyNumber?: string | null;
    address?: string | null;
    postalCode?: string | null;
    city?: string | null;
    country?: string | null;
}

/** Who a receipt is made out to, or null while something it must say is missing. */
export function receiptDonor(d: DonorDetails): ReceiptContent["donor"] | null {
    const addressLines = donorAddressLines(d);
    if (!addressLines) return null;
    const company = d.companyName?.trim();
    if (company) {
        const legalForm = d.companyLegalForm?.trim() ?? "", number = d.companyNumber ?? "";
        if (!legalForm || (!number && isFrance(d.country))) return null;
        return {name: company, addressLines, company: {legalForm, number}};
    }
    const name = `${d.firstName ?? ""} ${d.lastName ?? ""}`.trim();
    return name ? {name, addressLines} : null;
}

/** The articles a donor's receipt cites: a company's reduction is always article 238 bis's. */
export const articlesFor = (donor: ReceiptContent["donor"], articles: ReceiptArticle[]): ReceiptArticle[] =>
    donor.company ? ["238 bis"] : articles;

/** "12 mars 2026" in Paris time */
export const longDate = (iso: string | Date) =>
    new Date(iso).toLocaleDateString("fr-FR", {timeZone: "Europe/Paris", day: "numeric", month: "long", year: "numeric"});

/** The buyer and donor of the specimens: obviously made up */
const SPECIMEN_PERSON = {name: "Camille Exemple", email: "camille@exemple.fr", addressLines: ["12 rue des Exemples", "75011 Paris"]};

/**
 * A made-up invoice with the configuration's wording, to see how the real ones will look. Never
 * stored and never numbered: its number is the series' first of the year.
 */
export function specimenInvoiceContent(config: BillingConfig, now = new Date()): InvoiceContent {
    const lines = [
        {label: "T-shirt Le Trèfle — M", quantity: 2, unitCents: 1500, totalCents: 3000},
        {label: "Tote bag", quantity: 1, unitCents: 1000, totalCents: 1000},
    ];
    const shippingCents = 490;
    return {
        kind: "INVOICE",
        number: documentNumber(config.invoices.prefix, parisYear(now), 1),
        issuedAt: now.toISOString(),
        seller: config.organization,
        buyer: SPECIMEN_PERSON,
        orderReference: "SPECIMEN",
        paidAt: now.toISOString(),
        lines,
        shippingLabel: "Frais de port",
        shippingCents,
        discountLabel: null,
        discountCents: 0,
        totalCents: lines.reduce((s, l) => s + l.totalCents, 0) + shippingCents,
        donationCents: 500,
        vatMention: config.invoices.vatMention,
        footer: config.invoices.footer,
    };
}

/** A made-up tax receipt for a 50 € gift, with the configuration's wording and signature. */
export function specimenReceiptContent(config: BillingConfig, now = new Date()): ReceiptContent {
    const amountCents = 5000;
    const r = config.receipts;
    return {
        number: documentNumber(r.prefix, parisYear(now), 1),
        issuedAt: now.toISOString(),
        organization: config.organization,
        quality: RECEIPT_QUALITIES[r.quality],
        qualityDetail: r.qualityDetail,
        articles: r.articles,
        donor: {name: SPECIMEN_PERSON.name, addressLines: SPECIMEN_PERSON.addressLines},
        amountCents,
        amountInWords: amountInWords(amountCents),
        paidAt: now.toISOString(),
        form: "Déclaration de don manuel",
        nature: "Numéraire",
        method: "Carte bancaire (paiement en ligne via HelloAsso)",
        signatoryName: r.signatoryName,
        signatoryTitle: r.signatoryTitle,
        signatoryEmail: r.signatoryEmail,
        letter: r.letter,
        signatureFileId: r.signatureFileId,
    };
}
