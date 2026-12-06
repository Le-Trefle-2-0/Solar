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
    isDiscordInvite,
    isGoogleAdsConfigured,
    isGoogleAdsHeld,
    markGoogleAdsLoaded,
    onGoogleAdsReady,
    revokeGoogleAds,
    trackConversion,
    trackPageView,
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

    // A page view for each page reached by a client-side navigation, once the tag can send (the
    // first page's leaves with initGoogleAds). trackPageView checks the rest (consent, tag loaded,
    // public page, chat window never opened) and sends one per page.
    useEffect(() => {
        if (choice !== 'granted' || held) return;
        return onGoogleAdsReady(() => trackPageView(pathname));
    }, [choice, held, pathname]);

    // "Clic Rejoindre le Discord": any link to the invitation on a public page, the landing buttons
    // as well as links written in a recruitment's description. trackConversion checks the rest
    // (consent, tag loaded, public page, chat window never opened).
    useEffect(() => {
        if (choice !== 'granted' || !publicPage) return;
        const onClick = (event: MouseEvent) => {
            if (event.button !== 0 && event.button !== 1) return;
            const link = (event.target as Element | null)?.closest?.('a[href]');
            if (link && isDiscordInvite(link.getAttribute('href'))) trackConversion('discord');
        };
        document.addEventListener('click', onClick, true);
        // A middle click opens the invitation too
        document.addEventListener('auxclick', onClick, true);
        return () => {
            document.removeEventListener('click', onClick, true);
            document.removeEventListener('auxclick', onClick, true);
        };
    }, [choice, publicPage]);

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
