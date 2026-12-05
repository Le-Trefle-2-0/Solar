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
    payer?: {firstName?: string; lastName?: string; email?: string};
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

/**
 * A checkout as HelloAsso knows it: its order appears once the payment is authorized.
 * Null when HelloAsso does not know it.
 */
export async function getHelloAssoCheckoutIntent(checkoutIntentId: number): Promise<import("./shop").CheckoutIntentState | null> {
    const token = await getHelloAssoToken();
    const slug = process.env.HELLOASSO_ORGANIZATION_SLUG;
    if (!slug) throw new Error("HELLOASSO_ORGANIZATION_SLUG is not defined");
    const response = await fetch(
        `${helloAssoApiBase()}/v5/organizations/${encodeURIComponent(slug)}/checkout-intents/${checkoutIntentId}`,
        {headers: {Authorization: `Bearer ${token}`}, cache: "no-store"},
    );
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Failed to read HelloAsso checkout intent: ${response.status}`);
    return response.json();
}
