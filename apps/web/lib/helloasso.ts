export interface HelloAssoTokenResponse {
    access_token: string;
    expires_in: number;
    token_type: string;
}

export interface HelloAssoCheckoutIntentResponse {
    id: number;
    redirectUrl: string;
}

/**
 * HelloAsso's API: production, or the sandbox (https://api.helloasso-sandbox.com) when
 * HELLOASSO_API_URL says so, to try payments with test cards.
 */
export function helloAssoApiBase(): string {
    return (process.env.HELLOASSO_API_URL || "https://api.helloasso.com").replace(/\/$/, "");
}

export const isHelloAssoSandbox = () => helloAssoApiBase().includes("sandbox");

/** The access token is reused until shortly before it expires: one per hour, not one per visitor (#280). */
let cachedToken: { value: string; expiresAt: number } | null = null;

export async function getHelloAssoToken(): Promise<string> {
    if (cachedToken && cachedToken.expiresAt > Date.now()) return cachedToken.value;
    const clientId = process.env.HELLOASSO_CLIENT_ID;
    const clientSecret = process.env.HELLOASSO_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
        throw new Error("HELLOASSO_CLIENT_ID or HELLOASSO_CLIENT_SECRET is not defined");
    }

    const response = await fetch(`${helloAssoApiBase()}/oauth2/token`, {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
            grant_type: "client_credentials",
            client_id: clientId,
            client_secret: clientSecret,
        }),
    });

    if (!response.ok) {
        const error = await response.text();
        console.error("HelloAsso Auth Error:", error);
        throw new Error(`Failed to get HelloAsso token: ${response.statusText}`);
    }

    const data: HelloAssoTokenResponse = await response.json();
    const lifetimeMs = Math.max(0, (Number(data.expires_in) || 0) - 60) * 1000;
    cachedToken = lifetimeMs > 0 ? {value: data.access_token, expiresAt: Date.now() + lifetimeMs} : null;
    return data.access_token;
}

export async function createHelloAssoCheckoutIntent(params: {
    totalAmount: number;
    initialAmount?: number;
    itemName: string;
    backUrl: string;
    errorUrl: string;
    returnUrl: string;
    containsDonation: boolean;
    metadata?: Record<string, any>;
    /** Prefills HelloAsso's form; personal data, never logged */
    payer?: {firstName?: string; lastName?: string; email?: string; companyName?: string};
}): Promise<HelloAssoCheckoutIntentResponse> {
    const token = await getHelloAssoToken();
    const slug = process.env.HELLOASSO_ORGANIZATION_SLUG;

    if (!slug) {
        throw new Error("HELLOASSO_ORGANIZATION_SLUG is not defined");
    }

    // Ensure amounts are integers
    const totalAmount = Math.round(params.totalAmount);
    const initialAmount = params.initialAmount ? Math.round(params.initialAmount) : totalAmount;

    // HelloAsso requires HTTPS for all redirect URLs
    const checkHttps = (url: string, name: string) => {
        if (!url.startsWith("https://")) {
            console.warn(`HelloAsso warning: ${name} should start with https://. Current value: ${url}`);
        }
    };

    checkHttps(params.backUrl, "backUrl");
    checkHttps(params.errorUrl, "errorUrl");
    checkHttps(params.returnUrl, "returnUrl");

    const bodyObj: any = {
        totalAmount,
        initialAmount,
        itemName: params.itemName.normalize("NFD").replace(/[\u0300-\u036f]/g, ""), // Remove accents
        backUrl: params.backUrl,
        errorUrl: params.errorUrl,
        returnUrl: params.returnUrl,
        containsDonation: params.containsDonation,
    };

    if (params.metadata) {
        bodyObj.metadata = params.metadata;
    }

    if (!params.payer) console.log("HelloAsso Request Body:", JSON.stringify(bodyObj));
    else bodyObj.payer = params.payer;
    const body = JSON.stringify(bodyObj);

    const response = await fetch(`${helloAssoApiBase()}/v5/organizations/${slug}/checkout-intents`, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
        },
        body,
    });

    if (!response.ok) {
        const errorText = await response.text();
        console.error("HelloAsso Checkout Intent Error Status:", response.status);
        console.error("HelloAsso Checkout Intent Error Body:", errorText);
        throw new Error(`Failed to create HelloAsso checkout intent: ${response.statusText} - ${errorText}`);
    }

    const data = await response.json();

    // Some versions of the API return 'url' instead of 'redirectUrl'
    return {
        id: data.id,
        redirectUrl: data.redirectUrl || data.url
    };
}

/** The part of GET /checkout-intents/{id} used here (https://dev.helloasso.com, CheckoutIntentResponse). */
export interface HelloAssoCheckoutIntentDetails {
    id: number;
    redirectUrl?: string | null;
    metadata?: Record<string, unknown> | null;
    /** Only once the payment is authorized. */
    order?: {
        id: number;
        checkoutIntentId?: number | null;
        /** In cents. */
        amount?: { total?: number; vat?: number; discount?: number } | null;
        items?: Array<{ id?: number; amount?: number; type?: string; state?: string }> | null;
        payments?: Array<{
            id?: number;
            /** In cents, the voluntary contribution included. */
            amount?: number;
            /** The voluntary contribution to HelloAsso, in cents. */
            amountTip?: number | null;
            state?: string;
            installmentNumber?: number | null;
            date?: string;
        }> | null;
        /** Who paid: name, e-mail, and the address when HelloAsso asked for it (a tax receipt needs it) */
        payer?: {
            email?: unknown; firstName?: unknown; lastName?: unknown;
            address?: unknown; zipCode?: unknown; city?: unknown; country?: unknown;
        } | null;
    } | null;
}

/** HelloAsso's ids are 32-bit integers: anything else in the address is not looked up. */
export function parseCheckoutIntentId(raw: unknown): number | null {
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (typeof value !== "string" || !/^\d{1,10}$/.test(value)) return null;
    const id = Number(value);
    return id > 0 && id <= 2_147_483_647 ? id : null;
}

/**
 * Reads a checkout intent back (GET /v5/organizations/{slug}/checkout-intents/{id}), to check a
 * payment instead of trusting the return address. null when HelloAsso does not know it.
 */
export async function getHelloAssoCheckoutIntent(checkoutIntentId: number): Promise<HelloAssoCheckoutIntentDetails | null> {
    const slug = process.env.HELLOASSO_ORGANIZATION_SLUG;
    if (!slug) throw new Error("HELLOASSO_ORGANIZATION_SLUG is not defined");
    const token = await getHelloAssoToken();

    const response = await fetch(
        `${helloAssoApiBase()}/v5/organizations/${encodeURIComponent(slug)}/checkout-intents/${checkoutIntentId}`,
        {headers: {Authorization: `Bearer ${token}`, Accept: "application/json"}, cache: "no-store"},
    );
    if (response.status === 404) return null;
    if (!response.ok) {
        throw new Error(`HelloAsso checkout intent ${checkoutIntentId}: ${response.status} ${await response.text()}`);
    }
    return await response.json() as HelloAssoCheckoutIntentDetails;
}

/** Item types that are a gift to the association (not HelloAsso's voluntary contribution). */
const DONATION_ITEM_TYPES = new Set(["Donation", "MonthlyDonation"]);
const PAID_ITEM_STATES = new Set(["Processed", "Registered"]);

/**
 * The confirmed donation of a checkout intent, or why there is none. Confirmed: HelloAsso returns
 * the order (which it does only once the payment is authorized) and its first payment is
 * Authorized. The value is the gift alone, in euros: HelloAsso's voluntary contribution is left
 * out, and for a monthly gift only the first payment counts.
 */
export function confirmedDonation(
    intent: HelloAssoCheckoutIntentDetails | null,
    checkoutIntentId: number,
): { ok: true; orderId: string; value: number } | { ok: false; reason: string } {
    if (!intent) return {ok: false, reason: "unknown checkout intent"};
    if (Number(intent.id) !== checkoutIntentId) return {ok: false, reason: "checkout intent id mismatch"};
    const order = intent.order;
    if (!order || !Number.isInteger(order.id) || order.id <= 0) return {ok: false, reason: "no order (payment not authorized)"};
    if (order.checkoutIntentId != null && Number(order.checkoutIntentId) !== checkoutIntentId) {
        return {ok: false, reason: "order of another checkout intent"};
    }

    const payments = [...(order.payments ?? [])].sort((a, b) =>
        (a.installmentNumber ?? 1) - (b.installmentNumber ?? 1)
        || String(a.date ?? "").localeCompare(String(b.date ?? "")));
    const first = payments[0];
    if (!first || first.state !== "Authorized") return {ok: false, reason: `first payment ${first?.state ?? "missing"}`};

    const cents = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0);
    // The first payment without the voluntary contribution
    const firstPayment = cents(first.amount) - cents(first.amountTip);
    // The gift as the order's items describe it (a monthly item may carry more than one month)
    const items = (order.items ?? []).filter(item => DONATION_ITEM_TYPES.has(String(item.type))
        && (item.state == null || PAID_ITEM_STATES.has(String(item.state))));
    const itemsTotal = items.reduce((sum, item) => sum + cents(item.amount), 0);
    // What the site asked for, in euros (app/actions/donations.ts)
    const requested = Math.round(Number(intent.metadata?.amount) * 100);

    const candidates = [firstPayment, itemsTotal].filter(n => n > 0);
    let valueCents = candidates.length ? Math.min(...candidates) : 0;
    if (valueCents <= 0 && Number.isFinite(requested) && requested > 0) valueCents = requested;
    if (valueCents <= 0) return {ok: false, reason: "no donation amount"};

    return {ok: true, orderId: String(order.id), value: valueCents / 100};
}
