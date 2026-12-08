/**
 * The visitor's choice about the Google Ads cookies (the only ones that need consent on the
 * public site: the site's own visit statistics set none). Kept in this browser for 6 months at most, then asked again.
 */

export type ConsentChoice = 'granted' | 'denied';

type StoredConsent = { choice: ConsentChoice; at: number };

export const CONSENT_KEY = 'trefle-cookie-consent';
/** 6 months, the longest the CNIL recommends keeping a choice before asking again. */
export const CONSENT_MAX_AGE_MS = 182 * 24 * 60 * 60 * 1000;

/** Sent on window when the choice changes (detail: the choice). */
export const CONSENT_CHANGE_EVENT = 'trefle:consent-change';
/** Sent on window to show the banner again ("Gérer les cookies"). */
export const CONSENT_OPEN_EVENT = 'trefle:consent-open';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The choice made on this page when the browser keeps nothing (private browsing without storage). */
let memoryChoice: ConsentChoice | null = null;
let storageFailed = false;

function storage(): StorageLike | null {
    try {
        return typeof window === 'undefined' ? null : window.localStorage;
    } catch {
        return null;
    }
}

/** The choice still valid in this browser, or null: never asked, expired, or unreadable. */
export function readConsent(store: StorageLike | null = storage(), now = Date.now()): ConsentChoice | null {
    if (!store || storageFailed) return memoryChoice;
    try {
        const saved = JSON.parse(store.getItem(CONSENT_KEY) ?? 'null') as Partial<StoredConsent> | null;
        if (!saved || (saved.choice !== 'granted' && saved.choice !== 'denied')) return null;
        if (typeof saved.at !== 'number' || saved.at > now || now - saved.at > CONSENT_MAX_AGE_MS) {
            store.removeItem(CONSENT_KEY);
            return null;
        }
        return saved.choice;
    } catch {
        return memoryChoice;
    }
}

export function saveConsent(choice: ConsentChoice, store: StorageLike | null = storage(), now = Date.now()) {
    memoryChoice = choice;
    try {
        store?.setItem(CONSENT_KEY, JSON.stringify({choice, at: now} satisfies StoredConsent));
    } catch {
        // Private browsing without storage: the choice holds for this page only
        storageFailed = true;
    }
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent<ConsentChoice>(CONSENT_CHANGE_EVENT, {detail: choice}));
    }
}

export function hasAdsConsent(): boolean {
    return readConsent() === 'granted';
}

export function openConsentBanner() {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(CONSENT_OPEN_EVENT));
}
