/**
 * Google Ads measurement for the public site (Google Ad Grants), in Google's "advanced" consent
 * mode: gtag.js loads on every public page from the start (googleAdsBootScript, in the server's
 * HTML), with every consent denied by default. Until the visitor accepts, gtag sets and reads no
 * cookie and sends only cookieless signals (gcs=G100), from which Google models the conversions;
 * once they accept, ad storage and measurement are granted (never ad personalisation). Page views
 * and the four conversions are sent by hand whatever the choice. Nothing personal is ever sent: no
 * email, name, phone nor form content, no query but the ad click ids, and no enhanced conversions.
 * Never on the sign-in pages, the volunteers' space, a call, the écoute inside Discord, nor once
 * the chat window has been opened.
 */

import {CONSENT_KEY, CONSENT_MAX_AGE_MS, type ConsentChoice} from './consent';
import {isPublicPage, PUBLIC_SECTIONS} from '../public-pages';

export type ConversionKind = 'donation' | 'application' | 'waitlist' | 'discord';

/** What a conversion may carry: an amount and the payment's id, never anything about a person. */
export type ConversionParams = {
    /** In euros. */
    value?: number;
    /** HelloAsso's order id: Google Ads counts one conversion per id. */
    transactionId?: string;
};

type Gtag = (...args: unknown[]) => void;
type AdsWindow = Window & {
    dataLayer?: unknown[];
    gtag?: Gtag;
    /** Set by googleAdsBootScript: starts the tag on this page (once), returns whether it did. */
    __trefleGadsBoot?: () => boolean;
    /** gtag.js has loaded. */
    __trefleGadsLoaded?: boolean;
    /** The stored choice the boot script replayed before the first page view. */
    __trefleGadsConsent?: ConsentChoice | null;
} & Record<string, unknown>;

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
/** The consent last given to gtag, so that the same choice is not sent twice. */
let appliedConsent: ConsentChoice | null | undefined;
const readyCallbacks = new Set<() => void>();

/** Sent on window when the tag is put on hold (the chat window opened). */
export const GOOGLE_ADS_HOLD_EVENT = 'trefle:google-ads-hold';
/** Sent on window by the boot script once gtag.js has loaded. */
export const GOOGLE_ADS_LOADED_EVENT = 'trefle:google-ads-loaded';

export const ALL_DENIED = {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied',
} as const;

/** What the visitor's "Accepter" grants: measurement, never ad personalisation (no remarketing). */
export const ACCEPTED = {
    ad_storage: 'granted',
    ad_user_data: 'granted',
    ad_personalization: 'denied',
    analytics_storage: 'granted',
} as const;

/** The tag's settings: no automatic page view, no Google signals, no personalisation, no enhanced conversions. */
export const GTAG_CONFIG = {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    allow_enhanced_conversions: false,
    url_passthrough: true,
} as const;

/** The ad click ids kept in a page view's address; any other query is dropped. */
export const AD_CLICK_IDS = ['gclid', 'gbraid', 'wbraid'];

/**
 * The script the root layout writes into every page's HTML (plain inline script, as the
 * accessibility one, so that it runs before React). On a public page, outside the écoute inside
 * Discord and when no conversation is under way in the chat window, it sets every consent to
 * denied, gives gtag the page's address without its query (but the ad click ids: gtag would
 * otherwise send the whole address on its own), replays the choice kept in this browser, configures
 * the tag and adds gtag.js to the
 * head. Elsewhere it only leaves window.__trefleGadsBoot, which components/google-ads-tag.tsx
 * calls when a client-side navigation reaches a public page. Empty without a valid id.
 */
export function googleAdsBootScript(id: string = googleAdsConfig().id): string {
    if (!ID_PATTERN.test(id)) return '';
    const json = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');
    return `(function(){
var w=window,d=document,id=${json(id)},sections=${json(PUBLIC_SECTIONS)};
function isPublic(p){return p==="/"||sections.some(function(s){return p===s||p.indexOf(s+"/")===0})}
function inDiscord(){return /\\.discordsays\\.com$/.test(location.hostname)||/[?&]frame_id=/.test(location.search)}
function inChat(){try{return !!localStorage.getItem("widget_channel_id")}catch(e){return false}}
function clean(){var q=new URLSearchParams(location.search),k=new URLSearchParams();${json(AD_CLICK_IDS)}.forEach(function(n){var v=q.get(n);if(v&&/^[A-Za-z0-9_-]{1,256}$/.test(v))k.set(n,v)});k=k.toString();return location.origin+location.pathname+(k?"?"+k:"")}
function stored(){try{var s=JSON.parse(localStorage.getItem(${json(CONSENT_KEY)})||"null"),now=Date.now();
if(s&&(s.choice==="granted"||s.choice==="denied")&&typeof s.at==="number"&&s.at<=now&&now-s.at<=${CONSENT_MAX_AGE_MS})return s.choice}catch(e){}return null}
w.__trefleGadsBoot=function(){
if(w.__trefleGadsBooted||inDiscord()||inChat()||!isPublic(location.pathname))return !!w.__trefleGadsBooted;
w.__trefleGadsBooted=true;w["ga-disable-"+id]=false;
w.dataLayer=w.dataLayer||[];w.gtag=w.gtag||function(){w.dataLayer.push(arguments)};
w.gtag("consent","default",${json({...ALL_DENIED, wait_for_update: 500})});
w.gtag("set","ads_data_redaction",true);
w.gtag("set","url_passthrough",true);
w.gtag("set","page_location",clean());
var c=stored();w.__trefleGadsConsent=c;
if(c)w.gtag("consent","update",c==="granted"?${json(ACCEPTED)}:${json(ALL_DENIED)});
w.gtag("js",new Date());
w.gtag("config",id,${json(GTAG_CONFIG)});
var s=d.createElement("script");s.async=true;s.id="google-ads-gtag";
s.src="https://www.googletagmanager.com/gtag/js?id="+encodeURIComponent(id);
s.onload=function(){w.__trefleGadsLoaded=true;w.dispatchEvent(new Event(${json(GOOGLE_ADS_LOADED_EVENT)}))};
(d.head||d.documentElement).appendChild(s);
return true};
w.__trefleGadsBoot();
})();`;
}

function adsWindow(): AdsWindow | null {
    return typeof window === 'undefined' ? null : (window as unknown as AdsWindow);
}

/**
 * Starts the tag on a public page reached by a client-side navigation (the first page's starts
 * with the boot script). Nothing once the chat window was opened. Returns whether gtag is set up.
 */
export function bootGoogleAds(): boolean {
    const w = adsWindow();
    if (!w || heldForChat || !isGoogleAdsConfigured()) return false;
    try {
        const booted = w.__trefleGadsBoot?.() === true;
        if (booted && appliedConsent === undefined) appliedConsent = w.__trefleGadsConsent ?? null;
        if (w.__trefleGadsLoaded) markGoogleAdsLoaded();
        return booted;
    } catch {
        return false;
    }
}

/** gtag.js has loaded (not blocked): conversions can leave. */
export function markGoogleAdsLoaded() {
    if (tagLoaded) return;
    tagLoaded = true;
    for (const callback of [...readyCallbacks]) {
        try {
            callback();
        } catch {
            // One caller's mistake does not stop the others
        }
    }
}

/** The tag can send: configured, gtag.js loaded, chat window never opened. Consent is gtag's business. */
export function isGoogleAdsReady(): boolean {
    return tagLoaded && !heldForChat && isGoogleAdsConfigured();
}

/**
 * The visitor's choice, given to gtag: "Accepter" grants ad storage and measurement (never ad
 * personalisation); "Refuser", or a withdrawal, denies everything and removes the Google cookies
 * already set. The tag keeps sending its cookieless signals. Not twice the same choice.
 */
export function applyGoogleAdsConsent(choice: ConsentChoice | null) {
    const w = adsWindow();
    if (!w || choice === null || choice === appliedConsent) return;
    try {
        if (typeof w.gtag !== 'function' || heldForChat) {
            if (choice === 'denied') removeGoogleCookies(w);
            return;
        }
        w.gtag('consent', 'update', choice === 'granted' ? {...ACCEPTED} : {...ALL_DENIED});
        appliedConsent = choice;
        if (choice === 'denied') removeGoogleCookies(w);
    } catch {
        // Nothing here must break the page
    }
}

/**
 * The chat window is open: until the next full page load, the tag is switched off (Google's
 * opt-out flag), every consent is denied and nothing is sent, not even a cookieless signal.
 * Google's automatic form detection (a setting of the Google Ads account) would otherwise report
 * the chat's message form.
 */
export function holdGoogleAdsForChat() {
    if (heldForChat) return;
    heldForChat = true;
    const w = adsWindow();
    if (!w) return;
    try {
        const {id} = googleAdsConfig();
        if (id) w[`ga-disable-${id}`] = true;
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
 * client-side navigation to a public page for example). Returns the function that stops listening.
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

function removeGoogleCookies(w: AdsWindow) {
    const host = w.location.hostname;
    const domains = ['', host, `.${host}`, `.${host.split('.').slice(-2).join('.')}`];
    for (const cookie of w.document.cookie.split(';')) {
        const name = cookie.split('=')[0]?.trim();
        if (!name || !GOOGLE_COOKIE_PREFIXES.some(prefix => name.startsWith(prefix))) continue;
        for (const domain of domains) {
            w.document.cookie = `${name}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ''}`;
        }
    }
}

/** The page's address for Google: origin and path, and of the query only the ad click ids. */
export function pageLocation(origin: string, path: string, search: string | null | undefined): string {
    const query = new URLSearchParams(search ?? '');
    const kept = new URLSearchParams();
    for (const key of AD_CLICK_IDS) {
        const value = query.get(key);
        if (value && /^[A-Za-z0-9_-]{1,256}$/.test(value)) kept.set(key, value);
    }
    const rest = kept.toString();
    return `${origin}${path}${rest ? `?${rest}` : ''}`;
}

/**
 * Sends the view of a public page, whatever the visitor chose (without consent gtag makes it a
 * cookieless signal): once per page in a row, never once the chat window was opened, never
 * elsewhere than on a public page. Waits in dataLayer until gtag.js has loaded. Returns whether
 * it was sent.
 */
export function trackPageView(pathname: string | null | undefined): boolean {
    try {
        const w = adsWindow();
        if (!w) return false;
        const path = String(pathname ?? '').split(/[?#]/)[0];
        if (!isPublicPage(path)) {
            // Away from the public site: coming back to the same page is a new view
            lastPageView = null;
            return false;
        }
        if (heldForChat || path === lastPageView || typeof w.gtag !== 'function' || !isGoogleAdsConfigured()) return false;
        const search = w.location.pathname === path ? w.location.search : '';
        const {id} = googleAdsConfig();
        const location = pageLocation(w.location.origin, path, search);
        // For every hit of this page, gtag's own included: never the address as the browser shows it
        w.gtag('set', 'page_location', location);
        w.gtag('event', 'page_view', {send_to: id, page_location: location, page_path: path});
        lastPageView = path;
        return true;
    } catch {
        return false;
    }
}

/**
 * Sends one conversion, whatever the visitor chose (without consent, gtag sends it without
 * cookies). Does nothing without configuration, a loaded tag, outside the public pages or once the
 * chat window was opened; never throws (ad blockers must break nothing). Returns whether it was sent.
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
