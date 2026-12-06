/**
 * Google Ads conversion tracking for the public site (Google Ad Grants): four conversions and
 * nothing else. The tag is loaded only after the visitor accepts (components/google-ads-tag.tsx),
 * only on the public pages, and nothing personal is ever sent: no email, name, phone nor form
 * content, no address query, and no enhanced conversions. Page views are sent by hand (never by
 * gtag's config), under the same conditions as the conversions.
 */

import {hasAdsConsent} from './consent';
import {isPublicPage} from '../public-pages';

export type ConversionKind = 'donation' | 'application' | 'waitlist' | 'discord';

/** What a conversion may carry: an amount and the payment's id, never anything about a person. */
export type ConversionParams = {
    /** In euros. */
    value?: number;
    /** HelloAsso's order id: Google Ads counts one conversion per id. */
    transactionId?: string;
};

type Gtag = (...args: unknown[]) => void;
type AdsWindow = Window & { dataLayer?: unknown[]; gtag?: Gtag } & Record<string, unknown>;

/** Read one by one so that Next.js writes their values into the browser's code at build time. */
export function googleAdsConfig() {
    return {
        id: process.env.NEXT_PUBLIC_GOOGLE_ADS_ID?.trim() || '',
        labels: {
            donation: process.env.NEXT_PUBLIC_GADS_LABEL_DONATION?.trim() || '',
            application: process.env.NEXT_PUBLIC_GADS_LABEL_APPLICATION?.trim() || '',
            waitlist: process.env.NEXT_PUBLIC_GADS_LABEL_WAITLIST?.trim() || '',
            discord: process.env.NEXT_PUBLIC_GADS_LABEL_DISCORD?.trim() || '',
        } satisfies Record<ConversionKind, string>,
    };
}

export const DISCORD_INVITE_URL = 'https://discord.gg/letrefle';

/** A link to the association's Discord invitation (discord.gg/letrefle, any letter case or query). */
export function isDiscordInvite(href: string | null | undefined): boolean {
    if (!href) return false;
    try {
        const url = new URL(href, 'https://letrefle.org');
        return url.hostname.toLowerCase() === 'discord.gg' && url.pathname.replace(/\/+$/, '').toLowerCase() === '/letrefle';
    } catch {
        return false;
    }
}

const ID_PATTERN = /^AW-\d{6,15}$/;
const LABEL_PATTERN = /^[A-Za-z0-9_-]{6,64}$/;

export function isGoogleAdsConfigured(): boolean {
    return ID_PATTERN.test(googleAdsConfig().id);
}

/** "AW-…/label", or null when the id or that conversion's label is missing or malformed. */
export function conversionTarget(kind: ConversionKind): string | null {
    const {id, labels} = googleAdsConfig();
    const label = labels[kind];
    if (!ID_PATTERN.test(id) || !LABEL_PATTERN.test(label ?? '')) return null;
    return `${id}/${label}`;
}

export const MAX_DONATION_VALUE = 100_000;

/**
 * The event's parameters, built from scratch: only a send_to (with the beacon transport for the
 * Discord click), and for a donation a value in
 * euros and an id made of digits and letters. Anything else given is dropped; a donation without
 * a valid value and id is not sent at all.
 */
export function conversionPayload(kind: ConversionKind, params?: ConversionParams): Record<string, string | number> | null {
    const sendTo = conversionTarget(kind);
    if (!sendTo) return null;
    // A click that opens Discord in a new tab: sent as a beacon, which outlives the page
    if (kind === 'discord') return {send_to: sendTo, transport_type: 'beacon'};
    if (kind !== 'donation') return {send_to: sendTo};

    const value = Number(params?.value);
    const transactionId = String(params?.transactionId ?? '');
    if (!Number.isFinite(value) || value <= 0 || value > MAX_DONATION_VALUE) return null;
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(transactionId)) return null;
    return {send_to: sendTo, value: Math.round(value * 100) / 100, currency: 'EUR', transaction_id: transactionId};
}

let tagLoaded = false;
let heldForChat = false;
/** The public page whose view was last sent: one page view per navigation. */
let lastPageView: string | null = null;
const readyCallbacks = new Set<() => void>();

/** Sent on window when the tag is put on hold (the chat window opened). */
export const GOOGLE_ADS_HOLD_EVENT = 'trefle:google-ads-hold';

const ALL_DENIED = {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied',
} as const;

function adsWindow(): AdsWindow | null {
    return typeof window === 'undefined' ? null : (window as unknown as AdsWindow);
}

/**
 * Sets up gtag before its script runs (the calls wait in dataLayer): consent mode v2, all denied
 * by default then granted since the visitor accepted, except ad personalisation (no remarketing).
 * Called only once the visitor has accepted.
 */
export function initGoogleAds(): boolean {
    const w = adsWindow();
    const {id} = googleAdsConfig();
    if (!w || !ID_PATTERN.test(id) || !hasAdsConsent() || heldForChat) return false;
    try {
        w[`ga-disable-${id}`] = false;
        if (typeof w.gtag !== 'function') {
            w.dataLayer = w.dataLayer || [];
            // gtag.js reads the arguments object itself, not an array
            w.gtag = function gtag() {
                // eslint-disable-next-line prefer-rest-params
                w.dataLayer!.push(arguments);
            };
            w.gtag('consent', 'default', {...ALL_DENIED});
            w.gtag('js', new Date());
            w.gtag('config', id, {
                send_page_view: false,
                allow_enhanced_conversions: false,
                allow_google_signals: false,
                allow_ad_personalization_signals: false,
                url_passthrough: false,
            });
        }
        w.gtag('consent', 'update', {
            ad_storage: 'granted',
            ad_user_data: 'granted',
            ad_personalization: 'denied',
            analytics_storage: 'granted',
        });
        // The page the visitor accepted on: it waits in dataLayer with the calls above and leaves
        // once gtag.js has loaded (never if it is blocked)
        sendPageView(w, w.location.pathname);
        return true;
    } catch {
        return false;
    }
}

/** gtag.js has loaded (not blocked): conversions can leave. */
export function markGoogleAdsLoaded() {
    tagLoaded = true;
    for (const callback of [...readyCallbacks]) {
        try {
            callback();
        } catch {
            // One caller's mistake does not stop the others
        }
    }
}

export function isGoogleAdsReady(): boolean {
    return tagLoaded && !heldForChat && isGoogleAdsConfigured() && hasAdsConsent();
}

/**
 * The chat window is open: until the next full page load, the tag does not load, sends nothing and
 * holds no consent. Google's automatic form detection (a setting of the Google Ads account, not of
 * this code) would otherwise report the chat's message form; with consent denied it sends nothing,
 * and that update itself sends nothing either (checked in the browser).
 */
export function holdGoogleAdsForChat() {
    if (heldForChat) return;
    heldForChat = true;
    const w = adsWindow();
    if (!w) return;
    try {
        if (typeof w.gtag === 'function') w.gtag('consent', 'update', {...ALL_DENIED});
        w.dispatchEvent(new Event(GOOGLE_ADS_HOLD_EVENT));
    } catch {
        // Nothing here must break the chat
    }
}

export function isGoogleAdsHeld(): boolean {
    return heldForChat;
}

/**
 * Calls back once the tag can send (at once if it already can, again if it loads later, after a
 * late consent for example). Returns the function that stops listening.
 */
export function onGoogleAdsReady(callback: () => void): () => void {
    readyCallbacks.add(callback);
    if (isGoogleAdsReady()) {
        try {
            callback();
        } catch {
            // Same as above
        }
    }
    return () => {
        readyCallbacks.delete(callback);
    };
}

/** Google cookies that may have been set while the visitor agreed. */
const GOOGLE_COOKIE_PREFIXES = ['_gcl_', '_ga', '_gid', '_gat'];

/**
 * After a refusal or a withdrawal: consent denied for everything, the tag switched off for the
 * rest of the visit, and the cookies it may have set removed.
 */
export function revokeGoogleAds() {
    const w = adsWindow();
    if (!w) return;
    try {
        const {id} = googleAdsConfig();
        if (id) w[`ga-disable-${id}`] = true;
        if (typeof w.gtag === 'function') {
            w.gtag('consent', 'update', {...ALL_DENIED});
        }
        const host = w.location.hostname;
        const domains = ['', host, `.${host}`, `.${host.split('.').slice(-2).join('.')}`];
        for (const cookie of w.document.cookie.split(';')) {
            const name = cookie.split('=')[0]?.trim();
            if (!name || !GOOGLE_COOKIE_PREFIXES.some(prefix => name.startsWith(prefix))) continue;
            for (const domain of domains) {
                w.document.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ''}`;
            }
        }
    } catch {
        // Nothing here must break the page
    }
}

/**
 * The page view itself: only on a public page, once per page in a row, with the address as origin
 * and path (gtag would otherwise take the whole address, query included).
 */
function sendPageView(w: AdsWindow, pathname: string | null | undefined): boolean {
    const path = String(pathname ?? '').split(/[?#]/)[0];
    if (!isPublicPage(path)) {
        // Away from the public site: coming back to the same page is a new view
        lastPageView = null;
        return false;
    }
    if (path === lastPageView || typeof w.gtag !== 'function') return false;
    const {id} = googleAdsConfig();
    w.gtag('event', 'page_view', {send_to: id, page_location: `${w.location.origin}${path}`, page_path: path});
    lastPageView = path;
    return true;
}

/**
 * Sends the view of a page reached by a client-side navigation (the first page's leaves with
 * initGoogleAds). Same conditions as a conversion: consent, configuration, a loaded tag, a public
 * page, the chat window never opened; never twice for the same page. Returns whether it was sent.
 */
export function trackPageView(pathname: string | null | undefined): boolean {
    try {
        const w = adsWindow();
        if (!w) return false;
        // Away from the public site, it only forgets the last page
        if (!isPublicPage(String(pathname ?? '').split(/[?#]/)[0]) || isGoogleAdsReady()) return sendPageView(w, pathname);
        return false;
    } catch {
        return false;
    }
}

/**
 * Sends one conversion. Does nothing without consent, configuration, a loaded tag, or outside the
 * public pages; never throws (ad blockers must break nothing). Returns whether it was sent.
 */
export function trackConversion(kind: 'donation', params: ConversionParams): boolean;
export function trackConversion(kind: 'application' | 'waitlist' | 'discord'): boolean;
export function trackConversion(kind: ConversionKind, params?: ConversionParams): boolean {
    try {
        const w = adsWindow();
        if (!w || !isGoogleAdsReady() || typeof w.gtag !== 'function') return false;
        if (!isPublicPage(w.location.pathname)) return false;
        const payload = conversionPayload(kind, params);
        if (!payload) return false;
        w.gtag('event', 'conversion', payload);
        return true;
    } catch {
        return false;
    }
}
