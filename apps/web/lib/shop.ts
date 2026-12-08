/**
 * The shop (/boutique): pure rules shared by the pages, the actions and the admin. HelloAsso only
 * takes the payment; the catalogue, the stock and the orders are Solar's.
 */

/** Settings key of the shop's configuration (JSON). */
export const SHOP_SETTINGS_KEY = "shop_config";

/** How long an unpaid order holds its articles: HelloAsso's payment page lasts 15 minutes (a held stock is a stock others cannot buy) */
export const RESERVATION_MS = 20 * 60 * 1000;

export const MAX_QUANTITY_PER_LINE = 20;
export const MAX_LINES = 30;
/** Articles in one order, all lines together: one unpaid order cannot hold the whole stock */
export const MAX_UNITS_PER_ORDER = 40;

export interface ShopConfig {
    /** The shop is open: products are shown and can be ordered */
    enabled: boolean;
    shippingEnabled: boolean;
    /** Postage of an order, in cents */
    shippingCents: number;
    /** Postage is free from this amount of articles (cents); null: never */
    freeShippingFromCents: number | null;
    pickupEnabled: boolean;
    /** Where and when orders are collected, shown to buyers */
    pickupInfo: string;
    /** Short text at the top of the shop (optional) */
    notice: string;
    /** Address told of each paid order (optional) */
    notifyEmail: string;
    /** The cart offers to add a donation to the purchase */
    donationEnabled: boolean;
    /** The amounts offered, in cents (the buyer may type another) */
    donationSuggestionsCents: number[];
    /** What the cart says above the amounts */
    donationMessage: string;
}

export const DEFAULT_DONATION_MESSAGE =
    "Vous pouvez ajouter un don à votre commande pour soutenir l'écoute gratuite et anonyme du Trèfle 2.0.";

/** The most a buyer may add as a donation to an order, in cents */
export const MAX_ORDER_DONATION_CENTS = 100_000;

export const DEFAULT_SHOP_CONFIG: ShopConfig = {
    enabled: false,
    shippingEnabled: true,
    shippingCents: 500,
    freeShippingFromCents: null,
    pickupEnabled: false,
    pickupInfo: "",
    notice: "",
    notifyEmail: "",
    donationEnabled: false,
    donationSuggestionsCents: [200, 500, 1000],
    donationMessage: DEFAULT_DONATION_MESSAGE,
};

const int = (v: unknown, fallback: number, min = 0, max = 1_000_000) =>
    typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : fallback;
const str = (v: unknown, max: number) => typeof v === "string" ? v.slice(0, max) : "";

/** The stored configuration, with defaults for anything missing or malformed. */
export function parseShopConfig(raw: string | null | undefined): ShopConfig {
    let data: Record<string, unknown> = {};
    try {
        const parsed = raw ? JSON.parse(raw) : {};
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed;
    } catch {
        // Malformed: the defaults
    }
    const d = DEFAULT_SHOP_CONFIG;
    return {
        enabled: typeof data.enabled === "boolean" ? data.enabled : d.enabled,
        shippingEnabled: typeof data.shippingEnabled === "boolean" ? data.shippingEnabled : d.shippingEnabled,
        shippingCents: int(data.shippingCents, d.shippingCents),
        freeShippingFromCents: typeof data.freeShippingFromCents === "number" && Number.isInteger(data.freeShippingFromCents)
            && data.freeShippingFromCents >= 0 ? data.freeShippingFromCents : null,
        pickupEnabled: typeof data.pickupEnabled === "boolean" ? data.pickupEnabled : d.pickupEnabled,
        pickupInfo: str(data.pickupInfo, 1000),
        notice: str(data.notice, 1000),
        notifyEmail: str(data.notifyEmail, 255),
        donationEnabled: typeof data.donationEnabled === "boolean" ? data.donationEnabled : d.donationEnabled,
        donationSuggestionsCents: Array.isArray(data.donationSuggestionsCents)
            ? [...new Set(data.donationSuggestionsCents.filter((v): v is number =>
                typeof v === "number" && Number.isInteger(v) && v >= 100 && v <= MAX_ORDER_DONATION_CENTS))].sort((a, b) => a - b).slice(0, 4)
            : d.donationSuggestionsCents,
        donationMessage: typeof data.donationMessage === "string" ? data.donationMessage.slice(0, 500) : d.donationMessage,
    };
}

/** Delivery methods buyers may choose. */
export function deliveryMethods(config: ShopConfig): ("SHIPPING" | "PICKUP")[] {
    const methods: ("SHIPPING" | "PICKUP")[] = [];
    if (config.shippingEnabled) methods.push("SHIPPING");
    if (config.pickupEnabled) methods.push("PICKUP");
    return methods;
}

export function shippingFor(config: ShopConfig, delivery: "SHIPPING" | "PICKUP", itemsCents: number): number {
    if (delivery === "PICKUP") return 0;
    if (config.freeShippingFromCents !== null && itemsCents >= config.freeShippingFromCents) return 0;
    return config.shippingCents;
}

/** 1234 -> "12,34 €"; whole amounts without decimals: 1500 -> "15 €". */
export function formatPrice(cents: number): string {
    const euros = cents / 100;
    return new Intl.NumberFormat("fr-FR", {
        style: "currency",
        currency: "EUR",
        minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    }).format(euros).replace(/ /g, " ");
}

/** "T-shirt Trèfle (bio)" -> "t-shirt-trefle-bio" */
export function slugify(text: string): string {
    return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
        .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 100) || "article";
}

export const isSlug = (s: unknown): s is string => typeof s === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s) && s.length <= 120;

/** Units of a variant one may still order: its stock minus what unpaid orders hold. Null: not counted. */
export function availableUnits(stock: number | null, reserved: number): number | null {
    if (stock === null) return null;
    return Math.max(0, stock - reserved);
}

export interface CartLine {
    variantId: string;
    quantity: number;
}

export interface CatalogueVariant {
    id: string;
    name: string;
    priceCents: number;
    productName: string;
    productActive: boolean;
    /** Null: not counted */
    available: number | null;
}

export interface PricedLine {
    variantId: string;
    productName: string;
    variantName: string;
    unitPriceCents: number;
    quantity: number;
}

export type CartProblem =
    | {kind: "empty"}
    | {kind: "unavailable"; variantId: string}
    | {kind: "stock"; variantId: string; productName: string; available: number};

/**
 * The lines of a cart priced from the catalogue (never from the browser). Lines of the same variant
 * are merged; quantities are bounded.
 */
export function priceCart(lines: CartLine[], catalogue: Map<string, CatalogueVariant>)
    : {lines: PricedLine[]; itemsCents: number; problems: CartProblem[]} {
    const merged = new Map<string, number>();
    for (const line of lines.slice(0, MAX_LINES)) {
        const q = Math.floor(line.quantity);
        if (!Number.isFinite(q) || q < 1) continue;
        merged.set(line.variantId, Math.min(MAX_QUANTITY_PER_LINE, (merged.get(line.variantId) ?? 0) + q));
    }
    const priced: PricedLine[] = [];
    const problems: CartProblem[] = [];
    for (const [variantId, quantity] of merged) {
        const v = catalogue.get(variantId);
        if (!v || !v.productActive) {
            problems.push({kind: "unavailable", variantId});
            continue;
        }
        if (v.available !== null && v.available < quantity) {
            problems.push({kind: "stock", variantId, productName: v.productName, available: v.available});
            continue;
        }
        priced.push({variantId, productName: v.productName, variantName: v.name, unitPriceCents: v.priceCents, quantity});
    }
    if (!priced.length && !problems.length) problems.push({kind: "empty"});
    const itemsCents = priced.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);
    return {lines: priced, itemsCents, problems};
}

/** Compares two secrets in constant time. */
export function sameToken(a: string, b: string): boolean {
    if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

/** What GET checkout-intents/{id} returns, as far as payment goes. */
export interface CheckoutIntentState {
    id?: number;
    metadata?: Record<string, unknown> | null;
    order?: {
        id?: number;
        amount?: {total?: number} | null;
        payments?: {state?: string; amount?: number}[] | null;
        /** Who paid: name, e-mail, and the address when HelloAsso asked for it */
        payer?: {
            email?: unknown; firstName?: unknown; lastName?: unknown;
            address?: unknown; zipCode?: unknown; city?: unknown; country?: unknown;
        } | null;
    } | null;
}

/**
 * Whether HelloAsso says the order was paid, for the expected amount. The return address and the
 * notifications can be forged: only HelloAsso's own answer about the checkout counts.
 */
export function checkoutPaid(intent: CheckoutIntentState | null | undefined, expectedTotalCents: number, sandbox = false)
    : {paid: true; helloassoOrderId: number | null} | {paid: false} {
    const order = intent?.order;
    if (!order) return {paid: false};
    const ok = new Set(sandbox ? ["Authorized", "AuthorizedPreprod"] : ["Authorized"]);
    const authorized = (order.payments ?? []).filter(p => p?.state && ok.has(p.state));
    if (!authorized.length) return {paid: false};
    // The order's total, else what the authorized payments add up to
    const total = typeof order.amount?.total === "number"
        ? order.amount.total
        : authorized.reduce((s, p) => s + (typeof p.amount === "number" ? p.amount : 0), 0);
    if (total !== expectedTotalCents) return {paid: false};
    return {paid: true, helloassoOrderId: typeof order.id === "number" ? order.id : null};
}

/**
 * Checkout ids a HelloAsso notification may point to. The notification itself proves nothing:
 * each id is checked with HelloAsso before anything changes.
 */
export function notificationIntentIds(body: unknown): {intentIds: number[]; shopOrderIds: string[]; donationIds: string[]} {
    const intentIds = new Set<number>();
    const shopOrderIds = new Set<string>();
    const donationIds = new Set<string>();
    const visit = (o: unknown, depth: number) => {
        if (!o || typeof o !== "object" || depth > 4) return;
        const rec = o as Record<string, unknown>;
        if (typeof rec.checkoutIntentId === "number" && Number.isInteger(rec.checkoutIntentId)) intentIds.add(rec.checkoutIntentId);
        if (typeof rec.shopOrderId === "string" && /^[a-z0-9]{10,40}$/.test(rec.shopOrderId)) shopOrderIds.add(rec.shopOrderId);
        if (typeof rec.donationId === "string" && /^[a-z0-9]{10,40}$/.test(rec.donationId)) donationIds.add(rec.donationId);
        for (const v of Object.values(rec)) if (v && typeof v === "object") visit(v, depth + 1);
    };
    visit(body, 0);
    return {
        intentIds: [...intentIds].slice(0, 10),
        shopOrderIds: [...shopOrderIds].slice(0, 10),
        donationIds: [...donationIds].slice(0, 10),
    };
}

export const ORDER_STATUS_LABELS: Record<string, string> = {
    PENDING: "En attente de paiement",
    PAID: "Payée",
    SHIPPED: "Expédiée / prête",
    COMPLETED: "Terminée",
    CANCELLED: "Annulée",
};

/** Statuses an order may go to from the admin. */
export const NEXT_STATUSES: Record<string, string[]> = {
    PENDING: ["CANCELLED"],
    PAID: ["SHIPPED", "COMPLETED", "CANCELLED"],
    SHIPPED: ["COMPLETED", "PAID", "CANCELLED"],
    COMPLETED: ["SHIPPED"],
    CANCELLED: [],
};

/** Whether an order of this status took its articles out of the stock. */
export const holdsStock = (status: string) => status === "PAID" || status === "SHIPPED" || status === "COMPLETED";

/**
 * Names HelloAsso accepts for the payer (Latin letters, accents, apostrophe, hyphen, space; not
 * one letter nor three identical in a row). Otherwise the payer is not prefilled: the buyer types it there.
 */
export function helloAssoName(name: string): string | null {
    const n = name.trim().replace(/\s+/g, " ");
    if (n.length < 2 || n.length > 100) return null;
    if (!/^[A-Za-zÀ-ÖØ-öø-ÿ' -]+$/.test(n)) return null;
    if (/(.)\1\1/i.test(n)) return null;
    if (!/[aeiouyàâäéèêëîïôöùûüÿAEIOUYÀÂÄÉÈÊËÎÏÔÖÙÛÜŸ]/.test(n)) return null;
    if (["test", "admin", "nom", "prenom", "prénom"].includes(n.toLowerCase())) return null;
    return n;
}

export interface PromoRule {
    kind: "AMOUNT" | "PERCENT";
    /** Cents (AMOUNT) or percentage (PERCENT) */
    value: number;
    includesShipping: boolean;
}

export interface PromoLimits {
    active: boolean;
    startsAt: Date | null;
    endsAt: Date | null;
    maxUses: number | null;
}

/** Codes are compared without case nor spaces: " noel-25 " is "NOEL-25". */
export const normalizePromoCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, "");

export const isPromoCode = (code: string) => /^[A-Z0-9_-]{3,40}$/.test(code);

/** Why a code cannot be used right now, said to the buyer; null when it can. */
export function promoProblem(promo: PromoLimits | null, uses: number, now = new Date()): string | null {
    if (!promo || !promo.active) return "Ce code promo n'existe pas.";
    if (promo.startsAt && now < promo.startsAt) return "Ce code promo n'est pas encore valable.";
    if (promo.endsAt && now > promo.endsAt) return "Ce code promo a expiré.";
    if (promo.maxUses !== null && uses >= promo.maxUses) return "Ce code promo a déjà été utilisé autant de fois que prévu.";
    return null;
}

/**
 * What a code takes off an order: never more than what it applies to (the articles, and the
 * postage if the code says so). Percentages are rounded to the cent.
 */
export function discountFor(rule: PromoRule, itemsCents: number, shippingCents: number): number {
    const base = itemsCents + (rule.includesShipping ? shippingCents : 0);
    const raw = rule.kind === "PERCENT" ? Math.round(base * Math.min(100, Math.max(0, rule.value)) / 100) : Math.max(0, rule.value);
    return Math.min(base, raw);
}

/** "−5 €", "−10 %", with "port compris" when it applies to the postage. */
export function promoLabel(rule: PromoRule): string {
    const off = rule.kind === "PERCENT" ? `−${rule.value} %` : `−${formatPrice(rule.value)}`;
    return rule.includesShipping ? `${off} (port compris)` : off;
}

/** Paris's offset from UTC at a moment, in ms (1 or 2 hours). */
function parisOffset(at: number): number {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Paris", hourCycle: "h23",
        year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(at).map(p => [p.type, Number(p.value)]));
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(at / 1000) * 1000;
}

/** The start (or the end) of a day in Paris, as a moment: what "from the 3rd" means to the shop team. */
export function parisDay(day: string, endOfDay: boolean): Date {
    const [y, m, d] = day.split("-").map(Number);
    const wall = endOfDay ? Date.UTC(y, m - 1, d, 23, 59, 59, 999) : Date.UTC(y, m - 1, d);
    return new Date(wall - parisOffset(wall - parisOffset(wall)));
}

/** A moment as the day it is in Paris (YYYY-MM-DD), for date fields. */
export function parisDateString(at: Date): string {
    return new Intl.DateTimeFormat("en-CA", {timeZone: "Europe/Paris"}).format(at);
}
