/**
 * A visitor's refusal of the visit statistics (Audience du site), kept in this browser until they
 * change their mind: the privacy policy's switch. The browser's own signals count as a refusal too
 * (Global Privacy Control, Do Not Track).
 */

export const AUDIENCE_OPTOUT_KEY = "trefle-audience-optout";
export const AUDIENCE_OPTOUT_EVENT = "trefle:audience-optout";

type Nav = {globalPrivacyControl?: boolean; doNotTrack?: string | null; webdriver?: boolean};

/** Whether this browser asked not to be counted. */
export function audienceRefused(): boolean {
    if (typeof window === "undefined") return true;
    const nav = navigator as Navigator & Nav;
    if (nav.globalPrivacyControl === true || nav.doNotTrack === "1" || nav.webdriver) return true;
    try {
        return window.localStorage.getItem(AUDIENCE_OPTOUT_KEY) === "1";
    } catch {
        return false;
    }
}

/** Whether the browser itself refuses (the switch then cannot turn the statistics on). */
export function browserRefusesAudience(): boolean {
    if (typeof window === "undefined") return false;
    const nav = navigator as Navigator & Nav;
    return nav.globalPrivacyControl === true || nav.doNotTrack === "1";
}

export function setAudienceRefused(refused: boolean) {
    try {
        if (refused) window.localStorage.setItem(AUDIENCE_OPTOUT_KEY, "1");
        else window.localStorage.removeItem(AUDIENCE_OPTOUT_KEY);
    } catch {
        // Private browsing without storage: nothing is kept, the page stops counting below
    }
    window.dispatchEvent(new Event(AUDIENCE_OPTOUT_EVENT));
}
