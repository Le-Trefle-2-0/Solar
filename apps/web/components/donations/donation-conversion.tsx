"use client";

import {useEffect} from "react";
import {onGoogleAdsReady, trackConversion} from "@/lib/analytics/google-ads";

const SENT_PREFIX = "trefle-gads-donation:";

/**
 * Reports a donation that HelloAsso confirmed to Google Ads, once: not again when the page is
 * reloaded (sessionStorage, and Google Ads also counts one conversion per transaction id). Waits
 * for gtag.js to load; sent whatever the visitor chose (without consent, gtag sends it without cookies).
 */
export function DonationConversion({transactionId, value}: { transactionId: string; value: number }) {
    useEffect(() => {
        const key = SENT_PREFIX + transactionId;
        const alreadySent = () => {
            try {
                return sessionStorage.getItem(key) !== null;
            } catch {
                return false;
            }
        };
        if (alreadySent()) return;

        let done = false;
        const send = () => {
            if (done || alreadySent()) {
                done = true;
                return;
            }
            if (!trackConversion("donation", {transactionId, value})) return;
            done = true;
            try {
                sessionStorage.setItem(key, "1");
            } catch {
                // Without storage, Google Ads' own deduplication by transaction id remains
            }
        };
        return onGoogleAdsReady(send);
    }, [transactionId, value]);

    return null;
}
