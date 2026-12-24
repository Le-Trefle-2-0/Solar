import {type Color, degrees, type PDFFont, type PDFPage, PDFDocument, rgb, StandardFonts} from "pdf-lib";
import {
    type BillingConfig,
    companyLines,
    type InvoiceContent,
    longDate,
    RECEIPT_ARTICLES,
    type ReceiptContent,
} from "@/lib/billing";
import {formatPrice} from "@/lib/shop";

/**
 * The PDFs of invoices and tax receipts, drawn from what was frozen at issue: the same document
 * comes out every time it is downloaded. They follow the association's letter template: logo and
 * name on the left of the letterhead, the recipient on the right, a green rule, place and date,
 * then the document, and the association in the footer of every page. A4, Helvetica (WinAnsi:
 * accents and € fine), the template's Arial.
 */

const A4: [number, number] = [595.28, 841.89];
/** The template's margins: 2.25 cm on the sides */
const MARGIN = 64;
const TOP = 42;
/** Room kept for the footer */
const BOTTOM = 72;
const GREY = rgb(114 / 255, 130 / 255, 126 / 255);
const GREEN_RULE = rgb(140 / 255, 192 / 255, 136 / 255);
const GREEN = rgb(78 / 255, 138 / 255, 74 / 255);
const LIGHT_RULE = rgb(0.9, 0.92, 0.91);
const LINE = rgb(0.84, 0.86, 0.85);
const BLACK = rgb(0, 0, 0);

interface Fonts {
    regular: PDFFont;
    bold: PDFFont;
    italic: PDFFont;
}

type FontName = keyof Fonts;

/** What every document draws besides its own content. */
export interface LetterAssets {
    /** The association's logo, PNG */
    logo?: Uint8Array | null;
}

export interface SignatureImage {
    bytes: Uint8Array;
    mime: string;
}

/** Characters the standard fonts cannot draw become close ones, or "?" */
function drawable(font: PDFFont, value: string): string {
    // WinAnsi has curly quotes, dashes and the ellipsis; not these
    const replaced = value.replace(/[  ]/g, " ").replace(/−/g, "-").replace(/ʼ/g, "'");
    let out = "";
    for (const ch of replaced) {
        try {
            font.encodeText(ch);
            out += ch;
        } catch {
            out += "?";
        }
    }
    return out;
}

/** Lines of at most `width` points, cut between words. */
function wrap(font: PDFFont, value: string, size: number, width: number): string[] {
    const lines: string[] = [];
    for (const paragraph of drawable(font, value).split("\n")) {
        let line = "";
        for (const word of paragraph.split(/\s+/)) {
            const candidate = line ? `${line} ${word}` : word;
            if (font.widthOfTextAtSize(candidate, size) <= width || !line) line = candidate;
            else {
                lines.push(line);
                line = word;
            }
        }
        lines.push(line);
    }
    return lines;
}

interface TextOptions {
    size?: number;
    font?: FontName;
    color?: Color;
    x?: number;
    width?: number;
    /** Space under each line */
    gap?: number;
    align?: "left" | "right" | "center";
}

/** Writes top-down, a new page when the current one is full. */
class Writer {
    page: PDFPage;
    y: number;

    constructor(readonly doc: PDFDocument, readonly fonts: Fonts) {
        this.page = doc.addPage(A4);
        this.y = A4[1] - TOP;
    }

    get width() {
        return A4[0] - 2 * MARGIN;
    }

    ensure(height: number) {
        if (this.y - height < BOTTOM) {
            this.page = this.doc.addPage(A4);
            this.y = A4[1] - TOP;
        }
    }

    text(value: string, {size = 10, font = "regular", color = BLACK, x = MARGIN, width = this.width, gap = 3, align = "left"}: TextOptions = {}) {
        const f = this.fonts[font];
        for (const line of wrap(f, value, size, width)) {
            this.ensure(size + gap);
            this.y -= size;
            const lineWidth = f.widthOfTextAtSize(line, size);
            const at = align === "right" ? x + width - lineWidth : align === "center" ? x + (width - lineWidth) / 2 : x;
            this.page.drawText(line, {x: at, y: this.y, size, font: f, color});
            this.y -= gap;
        }
    }

    /** Paragraphs separated by blank lines */
    paragraphs(value: string, options: TextOptions & {between?: number} = {}) {
        const blocks = value.split(/\n\s*\n/).map(b => b.trim()).filter(Boolean);
        blocks.forEach((block, i) => {
            this.text(block, options);
            if (i < blocks.length - 1) this.space(options.between ?? 6);
        });
    }

    /** A line of text on the right edge, at a given baseline */
    right(value: string, y: number, {size = 10, font = "regular" as FontName, color = BLACK} = {}) {
        const f = this.fonts[font];
        const safe = drawable(f, value);
        this.page.drawText(safe, {x: A4[0] - MARGIN - f.widthOfTextAtSize(safe, size), y, size, font: f, color});
    }

    rule(space = 8, color = LINE, thickness = 0.6) {
        this.ensure(space * 2);
        this.y -= space;
        this.page.drawLine({start: {x: MARGIN, y: this.y}, end: {x: A4[0] - MARGIN, y: this.y}, thickness, color});
        this.y -= space;
    }

    space(points: number) {
        this.y -= points;
    }
}

async function newDocument(title: string) {
    const doc = await PDFDocument.create();
    doc.setTitle(title);
    doc.setCreator("Solar — Le Trèfle 2.0");
    doc.setProducer("Solar");
    const fonts: Fonts = {
        regular: await doc.embedFont(StandardFonts.Helvetica),
        bold: await doc.embedFont(StandardFonts.HelveticaBold),
        italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    };
    return {doc, w: new Writer(doc, fonts)};
}

type Organization = BillingConfig["organization"];

/** The street lines and the town of an address */
const addressLines = (o: Organization) =>
    [...o.address.split("\n").map(l => l.trim()).filter(Boolean), `${o.postalCode} ${o.city}`.trim()].filter(Boolean);

/**
 * The template's letterhead: logo, name and tagline, then the association's address on the left;
 * the recipient on the right; a green rule under both.
 */
async function letterhead(w: Writer, o: Organization, recipient: {name: string; lines: string[]; note?: string}, logo?: Uint8Array | null) {
    const top = w.y;
    const nameX = MARGIN + 72;
    let image = null;
    if (logo) {
        try {
            image = await w.doc.embedPng(logo);
        } catch (e) {
            // A logo that cannot be read: the name alone
            console.error("[billing] letterhead logo not embedded:", e instanceof Error ? e.message : e);
        }
    }
    if (image) w.page.drawImage(image, {x: MARGIN + 6, y: top - 47, width: 47, height: 47});

    // Name and tagline beside the logo
    w.y = top - 4;
    w.text(o.name, {size: 22, font: "bold", x: image ? nameX : MARGIN, width: 290, gap: 4});
    if (o.tagline?.trim()) w.text(o.tagline, {size: 8.5, font: "italic", color: GREY, x: image ? nameX : MARGIN, width: 290});
    w.y = Math.min(w.y, top - 47) - 14;

    // The association
    const legal = o.legalForm?.trim();
    w.text(legal ? `${o.name} – ${legal}` : o.name, {size: 9.5, color: GREY, width: 280, gap: 3});
    for (const line of addressLines(o)) w.text(line, {size: 9.5, color: GREY, width: 280, gap: 3});
    const leftEnd = w.y;

    // The recipient, against the right margin
    const width = 200;
    const x = A4[0] - MARGIN - width;
    w.y = top;
    w.text(recipient.name, {size: 11, font: "bold", x, width, align: "right", gap: 10});
    for (const line of recipient.lines) w.text(line, {size: 9.5, color: GREY, x, width, align: "right", gap: 3});
    if (recipient.note) w.text(recipient.note, {size: 9, color: GREY, x, width, align: "right", gap: 3});

    w.y = Math.min(w.y, leftEnd) - 6;
    w.rule(8, GREEN_RULE, 1);
}

/** "Le Vigan, le 4 décembre 2026", against the right margin */
function placeAndDate(w: Writer, o: Organization, iso: string) {
    w.space(14);
    w.text(`${o.city.trim() ? `${o.city.trim()}, le` : "Le"} ${longDate(iso)}`, {size: 10, font: "italic", color: GREY, align: "right", gap: 0});
}

/** The association in the footer of every page, centred under a light rule. */
function footers(w: Writer, o: Organization) {
    const legal = o.legalForm?.trim();
    const parts = [
        o.name,
        [o.address.split("\n").map(l => l.trim()).filter(Boolean).join(", "), `${o.postalCode} ${o.city}`.trim()].filter(Boolean).join(", "),
        legal,
        o.rna && `RNA : ${o.rna}`,
        o.siret && `SIRET : ${o.siret}`,
    ].filter(Boolean) as string[];
    const font = w.fonts.regular;
    const size = 8;
    const width = A4[0] - 2 * MARGIN;
    const lines = wrap(font, parts.join("  ·  "), size, width);
    const pages = w.doc.getPages();
    pages.forEach((page, i) => {
        let y = 34 + (lines.length - 1) * 11;
        page.drawLine({start: {x: MARGIN, y: y + 14}, end: {x: A4[0] - MARGIN, y: y + 14}, thickness: 0.6, color: LIGHT_RULE});
        for (const line of lines) {
            page.drawText(line, {x: MARGIN + (width - font.widthOfTextAtSize(line, size)) / 2, y, size, font, color: GREY});
            y -= 11;
        }
        if (pages.length > 1) {
            const label = `${i + 1} / ${pages.length}`;
            page.drawText(label, {x: A4[0] - MARGIN - font.widthOfTextAtSize(label, size), y: 20, size, font, color: GREY});
        }
    });
}

export async function renderInvoicePdf(c: InvoiceContent, assets: LetterAssets = {}): Promise<Uint8Array> {
    const credit = c.kind === "CREDIT_NOTE";
    const title = `${credit ? "Avoir" : "Facture"} ${c.number}`;
    const {doc, w} = await newDocument(title);

    await letterhead(w, c.seller, {
        name: c.buyer.name,
        lines: [...companyLines(c.buyer.company), ...c.buyer.addressLines, ...(c.buyer.contact ? [`Contact : ${c.buyer.contact}`] : [])],
        note: c.buyer.email,
    }, assets.logo);
    placeAndDate(w, c.seller, c.issuedAt);
    w.space(10);

    w.text(credit ? "AVOIR" : "FACTURE", {size: 18, font: "bold", gap: 5});
    w.text(`N° ${c.number}`, {size: 11, font: "bold", gap: 4});
    if (credit && c.creditsNumber) w.text(`Annule la facture n° ${c.creditsNumber}`, {size: 10, gap: 3});
    w.text(`Commande ${c.orderReference}`, {size: 10, color: GREY});
    if (c.buyer.company) w.text("Nature de l'opération : livraison de biens", {size: 10, color: GREY});
    if (c.deliveryLines?.length) w.text(`Livraison : ${c.deliveryLines.join(", ")}`, {size: 10, color: GREY});
    w.space(16);

    // Lines: description, quantity, unit price, total
    const cols = {qty: MARGIN + w.width * 0.6, unit: MARGIN + w.width * 0.72};
    const header = w.y - 9;
    w.page.drawText("Désignation", {x: MARGIN, y: header, size: 9, font: w.fonts.bold, color: GREY});
    w.page.drawText("Qté", {x: cols.qty, y: header, size: 9, font: w.fonts.bold, color: GREY});
    w.page.drawText("Prix unitaire", {x: cols.unit, y: header, size: 9, font: w.fonts.bold, color: GREY});
    w.right("Total", header, {size: 9, font: "bold", color: GREY});
    w.y = header - 4;
    w.rule(4);
    // A credit note shows the invoice's amounts the other way round
    const money = (cents: number) => {
        const shown = credit ? -cents : cents;
        return shown < 0 ? `-${formatPrice(-shown)}` : formatPrice(shown);
    };
    for (const l of c.lines) {
        w.ensure(16);
        const y = w.y - 10;
        w.text(l.label, {size: 10, width: w.width * 0.58});
        w.page.drawText(String(l.quantity), {x: cols.qty, y, size: 10, font: w.fonts.regular});
        w.page.drawText(drawable(w.fonts.regular, formatPrice(l.unitCents)), {x: cols.unit, y, size: 10, font: w.fonts.regular});
        w.right(money(l.totalCents), y);
        w.space(3);
    }
    const row = (label: string, cents: number, bold = false) => {
        w.ensure(16);
        const y = w.y - 10;
        w.text(label, {size: 10, font: bold ? "bold" : "regular", width: w.width * 0.7});
        w.right(money(cents), y, {font: bold ? "bold" : "regular"});
    };
    if (c.shippingCents > 0 || c.shippingLabel) row(c.shippingLabel, c.shippingCents);
    if (c.discountCents > 0) row(c.discountLabel ?? "Réduction", -c.discountCents);
    w.rule(6);
    row(credit ? "Total de l'avoir" : "Total", c.totalCents, true);
    w.space(6);
    w.text(c.vatMention, {size: 9, color: GREY});
    w.space(14);

    if (!credit) {
        w.text(c.paidAt
            ? `Facture acquittée : payée le ${longDate(c.paidAt)}${c.totalCents > 0 ? " par carte bancaire, via HelloAsso" : ""}.`
            : "En attente de paiement.", {size: 10});
        if (c.donationCents > 0) {
            w.text(`Le paiement comprenait aussi un don de ${formatPrice(c.donationCents)}, qui n'est pas une vente et ne figure pas sur cette facture.`,
                {size: 9, color: GREY});
        }
    } else {
        w.text("Le remboursement est effectué sur le moyen de paiement utilisé lors de la commande.", {size: 10});
    }
    if (c.footer.trim()) {
        w.space(18);
        w.text(c.footer, {size: 8, color: GREY});
    }
    footers(w, c.seller);
    return doc.save();
}

/** A label on the left, its value beside it */
function field(w: Writer, label: string, value: string | string[], {bold = false} = {}) {
    const values = Array.isArray(value) ? value : [value];
    w.ensure(14 * values.length);
    const top = w.y;
    w.text(label, {size: 9, color: GREY, width: 130, gap: 0});
    const labelEnd = w.y;
    w.y = top;
    values.forEach(v => w.text(v, {size: 10, font: bold ? "bold" : "regular", x: MARGIN + 140, width: w.width - 140, gap: 2}));
    w.y = Math.min(w.y, labelEnd) - 5;
}

export async function renderReceiptPdf(c: ReceiptContent, signature?: SignatureImage | null, assets: LetterAssets = {}): Promise<Uint8Array> {
    const {doc, w} = await newDocument(`Reçu fiscal ${c.number}`);
    const o = c.organization;

    await letterhead(w, o, {name: c.donor.name, lines: [...companyLines(c.donor.company), ...c.donor.addressLines]}, assets.logo);
    placeAndDate(w, o, c.issuedAt);
    w.space(18);

    w.text(`Objet : reçu fiscal n° ${c.number}`, {size: 11, font: "bold", gap: c.replacesNumber ? 4 : 12});
    if (c.replacesNumber) w.text(`Annule et remplace le reçu fiscal n° ${c.replacesNumber}`, {size: 10, gap: 12});
    if (c.letter?.trim()) {
        w.text("Madame, Monsieur,", {size: 10.5, gap: 8});
        w.paragraphs(c.letter, {size: 10.5, gap: 3.5, between: 7});
        w.space(14);
    }

    // The receipt itself: what form Cerfa 11580 asks for, or 16216 (2041-MEC-SD) for a company
    const company = c.donor.company;
    w.text(company ? "Reçu des dons et versements effectués par les entreprises" : "Reçu au titre des dons à certains organismes d'intérêt général",
        {size: 12, font: "bold", color: GREEN, gap: 3});
    w.text(company
        ? "Article 238 bis du code général des impôts — modèle Cerfa n° 16216"
        : "Articles 200, 238 bis et 978 du code général des impôts — modèle Cerfa n° 11580", {size: 8.5, color: GREY, gap: 2});
    w.rule(6);

    field(w, "Bénéficiaire", [o.name, ...addressLines(o), ...(o.rna ? [`RNA : ${o.rna}`] : []), ...(o.siret ? [`SIREN/SIRET : ${o.siret}`] : [])]);
    field(w, "Objet", o.purpose);
    field(w, "Qualité", `${c.quality}${c.qualityDetail ? ` (${c.qualityDetail})` : ""}`);
    field(w, company ? "Entreprise donatrice" : "Donateur", [c.donor.name, ...companyLines(company), ...c.donor.addressLines]);
    w.rule(4);
    field(w, "Montant du don", `${formatPrice(c.amountCents)} (${c.amountInWords})`, {bold: true});
    field(w, "Date du versement", longDate(c.paidAt));
    field(w, "Forme du don", c.form);
    field(w, "Nature du don", c.nature);
    field(w, "Mode de versement", c.method);
    w.rule(4);
    w.text(`Le bénéficiaire reconnaît avoir reçu, au titre des dons et versements ouvrant droit à réduction d'impôt, la somme indiquée ci-dessus, et certifie sur l'honneur que les dons et versements qu'il reçoit ouvrent droit à la réduction d'impôt prévue à l'article${c.articles.length > 1 ? "s" : ""} ${c.articles.map(a => RECEIPT_ARTICLES[a]).join(", ")}.`,
        {size: 9.5, gap: 3});
    w.space(16);

    // The signature block of the template: name and title, e-mail, signature
    let image = null;
    if (signature) {
        try {
            image = signature.mime === "image/png" ? await doc.embedPng(signature.bytes) : await doc.embedJpg(signature.bytes);
        } catch {
            // An image that cannot be read: the receipt goes without it
        }
    }
    const scale = image ? Math.min(170 / image.width, 64 / image.height, 1) : 0;
    w.ensure(40 + (image ? image.height * scale : 0));
    w.text(`${c.signatoryName}, ${c.signatoryTitle}`, {size: 10.5, font: "bold", gap: 2});
    if (c.signatoryEmail?.trim()) w.text(c.signatoryEmail, {size: 9.5, color: GREY, gap: 2});
    if (image) {
        w.space(4);
        w.y -= image.height * scale;
        w.page.drawImage(image, {x: MARGIN, y: w.y, width: image.width * scale, height: image.height * scale});
    }
    footers(w, o);
    return doc.save();
}

/** A word across every page and a note in the margin. */
async function stamp(pdf: Uint8Array, word: string, note: string, title: string): Promise<Uint8Array> {
    const doc = await PDFDocument.load(pdf);
    const font = await doc.embedFont(StandardFonts.HelveticaBold);
    doc.setTitle(`${title} — ${doc.getTitle() ?? "document"}`);
    for (const page of doc.getPages()) {
        const {width, height} = page.getSize();
        const size = 96;
        const textWidth = font.widthOfTextAtSize(word, size);
        const angle = Math.atan2(height, width);
        // centred on the page, along its diagonal
        const x = width / 2 - Math.cos(angle) * textWidth / 2 + Math.sin(angle) * size * 0.35;
        const y = height / 2 - Math.sin(angle) * textWidth / 2 - Math.cos(angle) * size * 0.35;
        page.drawText(word, {x, y, size, font, color: rgb(0.85, 0.15, 0.15), opacity: 0.18, rotate: degrees(angle * 180 / Math.PI)});
        page.drawText(note, {x: 24, y: 12, size: 7, font, color: rgb(0.85, 0.15, 0.15)});
    }
    return doc.save();
}

/**
 * Stamps "SPÉCIMEN" across every page and in the margin, so a preview printed or sent by mistake
 * cannot pass for a real document.
 */
export const markSpecimen = (pdf: Uint8Array) =>
    stamp(pdf, "SPÉCIMEN", "Spécimen sans valeur : aperçu de la mise en page, aucune donnée réelle.", "Spécimen");

/** Stamps "ANNULÉ": a cancelled receipt is kept, but can no longer be used. */
export const markCancelled = (pdf: Uint8Array) => stamp(pdf, "ANNULÉ", "Reçu annulé, sans valeur.", "Annulé");
