"use client";

import {useEffect, useSyncExternalStore} from "react";
import {usePathname} from "next/navigation";
import Script from "next/script";
import {CookieConsentBanner} from "@/components/cookie-consent-banner";
import {CONSENT_CHANGE_EVENT, type ConsentChoice, readConsent} from "@/lib/analytics/consent";
import {
    GOOGLE_ADS_HOLD_EVENT,
    googleAdsConfig,
    initGoogleAds,
    isGoogleAdsConfigured,
    isGoogleAdsHeld,
    markGoogleAdsLoaded,
    revokeGoogleAds,
} from "@/lib/analytics/google-ads";
import {isPublicPage} from "@/lib/public-pages";

function subscribeHold(onChange: () => void) {
    window.addEventListener(GOOGLE_ADS_HOLD_EVENT, onChange);
    return () => window.removeEventListener(GOOGLE_ADS_HOLD_EVENT, onChange);
}

function subscribe(onChange: () => void) {
    window.addEventListener(CONSENT_CHANGE_EVENT, onChange);
    // A choice made in another tab
    window.addEventListener('storage', onChange);
    return () => {
        window.removeEventListener(CONSENT_CHANGE_EVENT, onChange);
        window.removeEventListener('storage', onChange);
    };
}

/**
 * The Google Ads tag of the public site, with its consent banner. Nothing loads before the visitor
 * accepts, nor outside the public pages (never in the volunteers' space, the sign-in pages or a
 * call), nor without NEXT_PUBLIC_GOOGLE_ADS_ID.
 */
export default function GoogleAdsTag() {
    const pathname = usePathname();
    const publicPage = isPublicPage(pathname);
    // undefined on the server and while hydrating: the choice is only in the browser
    const choice = useSyncExternalStore<ConsentChoice | null | undefined>(subscribe, readConsent, () => undefined);
    // The chat window was opened: nothing more until the next full page load
    const held = useSyncExternalStore(subscribeHold, isGoogleAdsHeld, () => false);

    // Before gtag.js runs (it is fetched after this commit): its calls wait in dataLayer
    useEffect(() => {
        if (choice === 'granted' && publicPage && !held) initGoogleAds();
        else if (choice === 'denied') revokeGoogleAds();
    }, [choice, publicPage, held]);

    if (!isGoogleAdsConfigured() || !publicPage) return null;

    return (
        <>
            {choice !== undefined && <CookieConsentBanner choice={choice}/>}
            {choice === 'granted' && !held && (
                <Script
                    id="google-ads-gtag"
                    src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(googleAdsConfig().id)}`}
                    strategy="afterInteractive"
                    onReady={markGoogleAdsLoaded}
                />
            )}
        </>
    );
}
