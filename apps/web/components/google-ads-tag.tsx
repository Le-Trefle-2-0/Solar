"use client";

import {useEffect, useSyncExternalStore} from "react";
import {usePathname} from "next/navigation";
import {CookieConsentBanner} from "@/components/cookie-consent-banner";
import {CONSENT_CHANGE_EVENT, type ConsentChoice, readConsent} from "@/lib/analytics/consent";
import {
    applyGoogleAdsConsent,
    bootGoogleAds,
    GOOGLE_ADS_HOLD_EVENT,
    GOOGLE_ADS_LOADED_EVENT,
    isDiscordInvite,
    isGoogleAdsConfigured,
    isGoogleAdsHeld,
    markGoogleAdsLoaded,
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
 * The Google Ads tag of the public site once React runs, with its consent banner. gtag.js itself
 * is started by the boot script of the root layout (lib/analytics/google-ads.ts), all consents
 * denied, before the visitor chooses; this component passes on their choice, and sends the page
 * views and the Discord clicks. Never outside the public pages (the volunteers' space, the sign-in
 * pages, a call), nor without NEXT_PUBLIC_GOOGLE_ADS_ID.
 */
export default function GoogleAdsTag() {
    const pathname = usePathname();
    const publicPage = isPublicPage(pathname);
    // undefined on the server and while hydrating: the choice is only in the browser
    const choice = useSyncExternalStore<ConsentChoice | null | undefined>(subscribe, readConsent, () => undefined);
    // The chat window was opened: nothing more until the next full page load
    const held = useSyncExternalStore(subscribeHold, isGoogleAdsHeld, () => false);

    // A public page reached by a client-side navigation (from /auth for example): start the tag.
    // On the first page the boot script has done it already; this only learns whether gtag.js loaded.
    useEffect(() => {
        if (!publicPage || held) return;
        bootGoogleAds();
        const onLoaded = () => markGoogleAdsLoaded();
        window.addEventListener(GOOGLE_ADS_LOADED_EVENT, onLoaded);
        return () => window.removeEventListener(GOOGLE_ADS_LOADED_EVENT, onLoaded);
    }, [publicPage, held]);

    // The visitor's choice, as it changes (the stored one was replayed by the boot script)
    useEffect(() => {
        if (choice !== undefined) applyGoogleAdsConsent(choice);
    }, [choice]);

    // A page view for each public page, accepted or not: without consent gtag sends it without
    // cookies. trackPageView checks the rest (public page, chat window never opened, once per page).
    useEffect(() => {
        if (!held) trackPageView(pathname);
    }, [held, pathname]);

    // "Clic Rejoindre le Discord": any link to the invitation on a public page, the landing buttons
    // as well as links written in a recruitment's description, accepted or not. trackConversion
    // checks the rest (tag loaded, public page, chat window never opened).
    useEffect(() => {
        if (!publicPage) return;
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
    }, [publicPage]);

    if (!isGoogleAdsConfigured() || !publicPage) return null;

    return choice !== undefined ? <CookieConsentBanner choice={choice}/> : null;
}
