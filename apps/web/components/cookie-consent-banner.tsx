"use client";

import {useEffect, useId, useRef, useState} from "react";
import Link from "next/link";
import {Button} from "@/components/ui/button";
import {CONSENT_OPEN_EVENT, type ConsentChoice, openConsentBanner, saveConsent} from "@/lib/analytics/consent";

/**
 * Asks whether the Google Ads cookie may be used. Shown until the visitor chooses, then again
 * from "Gérer les cookies" in the footer. Not modal: the page, and the chat window above all,
 * stay usable. Accept and refuse look the same, the choice is kept 6 months.
 */
export function CookieConsentBanner({choice}: { choice: ConsentChoice | null }) {
    const [reopened, setReopened] = useState(false);
    const titleRef = useRef<HTMLHeadingElement>(null);
    const titleId = useId();
    const descriptionId = useId();
    const open = choice === null || reopened;

    useEffect(() => {
        const onOpen = () => setReopened(true);
        window.addEventListener(CONSENT_OPEN_EVENT, onOpen);
        return () => window.removeEventListener(CONSENT_OPEN_EVENT, onOpen);
    }, []);

    // Opened on purpose: the keyboard and the screen reader go to it
    useEffect(() => {
        if (reopened) titleRef.current?.focus();
    }, [reopened]);

    if (!open) return null;

    const decide = (next: ConsentChoice) => {
        saveConsent(next);
        setReopened(false);
    };

    return (
        <section
            role="region"
            aria-labelledby={titleId}
            aria-describedby={descriptionId}
            className="fixed inset-x-3 bottom-24 z-40 rounded-xl border bg-background p-4 text-sm text-foreground shadow-lg sm:inset-x-auto sm:bottom-5 sm:left-5 sm:max-w-sm"
        >
            <h2 id={titleId} ref={titleRef} tabIndex={-1} className="mb-2 text-base font-semibold outline-none focus-visible:underline">
                Cookies de mesure
            </h2>
            <p id={descriptionId} className="mb-3 text-muted-foreground">
                Avec votre accord, un cookie de mesure nous aide à savoir comment les visiteurs découvrent notre
                site, pour mieux faire connaître l&apos;association. Il ne sert pas à vous proposer de publicité
                personnalisée, et rien de vos conversations ni de vos formulaires n&apos;est transmis.
                Votre choix est gardé 6 mois et se change à tout moment avec « Gérer les cookies », en bas de page.
                {choice ? <> Choix actuel : {choice === "granted" ? "accepté" : "refusé"}.</> : null}
            </p>
            <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" className="flex-1" onClick={() => decide("denied")}>
                    Refuser
                </Button>
                <Button type="button" variant="outline" className="flex-1" onClick={() => decide("granted")}>
                    Accepter
                </Button>
            </div>
            <Link href="/confidentialite#cookies" className="mt-3 inline-block text-primary underline underline-offset-4">
                Détails et partenaire concerné
            </Link>
        </section>
    );
}

/** The footer's "Gérer les cookies": shows the banner again. Only when the tag is configured. */
export function ManageCookiesButton({className}: { className?: string }) {
    return (
        <button
            type="button"
            className={className}
            onClick={openConsentBanner}
        >
            Gérer les cookies
        </button>
    );
}
