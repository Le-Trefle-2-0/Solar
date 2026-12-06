"use client";

import {useEffect, useState} from "react";
import {Download, Monitor, X} from "lucide-react";
import {Button} from "@/components/ui/button";
import {useTour} from "@/components/tour/tour-provider";
import {isDesktop} from "@/lib/desktop";
import {type DesktopOs, desktopOsFor, DOWNLOADED_MS, LATER_MS, OFFER_KEY, offerDue, OS_LABELS} from "@/lib/desktop-download";

/** After arriving: the page first */
const SHOW_AFTER_MS = 4000;

function hideFor(ms: number) {
    try {
        localStorage.setItem(OFFER_KEY, String(Date.now() + ms));
    } catch {
        // Storage refused: it comes back at the next visit
    }
}

/**
 * On a computer (Windows or macOS) in a browser: a card offering the desktop app, its latest
 * installer downloaded at once. « Plus tard » brings it back in a month, a download in three.
 * Never on a phone or a tablet, in the desktop app, nor during the guided tour.
 */
export function DesktopAppOffer() {
    const {active: touring} = useTour();
    const [os, setOs] = useState<DesktopOs | null>(null);

    useEffect(() => {
        if (touring) return;
        let timer: ReturnType<typeof setTimeout>;
        const check = () => {
            if (isDesktop()) return;
            // A dialog is open (documents to send, agreements…): once it is closed
            if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
                timer = setTimeout(check, SHOW_AFTER_MS);
                return;
            }
            let stored: string | null = null;
            try {
                stored = localStorage.getItem(OFFER_KEY);
            } catch {
                // Read as never answered
            }
            if (offerDue(stored)) setOs(desktopOsFor(navigator.userAgent, navigator.maxTouchPoints));
        };
        timer = setTimeout(check, SHOW_AFTER_MS);
        return () => clearTimeout(timer);
    }, [touring]);

    if (!os || touring) return null;

    const close = (ms: number) => {
        hideFor(ms);
        setOs(null);
    };

    return (
        <aside aria-labelledby="desktop-offer-title"
               className="fixed right-4 bottom-4 z-40 w-[22rem] max-w-[calc(100vw-2rem)] rounded-lg border bg-background p-4 shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
            <button type="button" onClick={() => close(LATER_MS)} aria-label="Fermer"
                    className="absolute top-2 right-2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
                <X className="size-4" aria-hidden/>
            </button>
            <div className="flex gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <Monitor className="size-5" aria-hidden/>
                </div>
                <div className="min-w-0 space-y-1 pr-4">
                    <h2 id="desktop-offer-title" className="font-semibold leading-tight">Solar sur votre ordinateur</h2>
                    <p className="text-sm text-muted-foreground">
                        L&apos;application de bureau : Solar dans sa propre fenêtre, les notifications même navigateur fermé, et les mises à jour toutes seules.
                    </p>
                </div>
            </div>
            <div className="mt-3 flex flex-wrap justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => close(LATER_MS)}>Plus tard</Button>
                <Button size="sm" asChild>
                    <a href={`/api/desktop/download?os=${os}`} onClick={() => close(DOWNLOADED_MS)}>
                        <Download className="mr-2 size-4" aria-hidden/>Télécharger pour {OS_LABELS[os]}
                    </a>
                </Button>
            </div>
        </aside>
    );
}
