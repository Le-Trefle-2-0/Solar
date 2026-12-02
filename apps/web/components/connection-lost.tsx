"use client";

import {useEffect, useState} from "react";
import {SolarSymbol} from "@/components/solar-symbol";
import {isDesktop} from "@/lib/desktop";

/**
 * The screen shown while the realtime connection is lost: the same as the desktop app's first
 * loading screen (apps/desktop/src/index.html), with the pulsing Solar symbol, a "Le saviez-vous ?"
 * tip and, once it lasts, help with a button to try again at once. Everything is in the page itself
 * (no image to load), so it shows with the server down.
 */

const TIPS = [
    "Choisissez les notifications que vous recevez dans Paramètres, onglet Notifications.",
    "Les notifications n'affichent jamais le contenu d'une écoute.",
    "« Ne pas déranger », depuis votre profil en bas à gauche, met en sourdine tout sauf les écoutes.",
    "Mentionnez un membre avec @ suivi de son nom : il en est prévenu.",
    "Cliquez sur le nom d'un membre pour voir son profil et lui écrire.",
];
/** Only true in the desktop app (same tips as its loading screen) */
const DESKTOP_TIPS = [
    "Fermer la fenêtre ne quitte pas Solar : il reste en arrière-plan pour vous prévenir.",
    "Solar peut se lancer au démarrage de l'ordinateur : activez-le dans Paramètres, onglet Notifications.",
    "Une page ne répond plus ? « Recharger », dans le menu de l'icône Solar, la rouvre.",
    "Un lien solar:// ouvre directement la bonne page dans l'application.",
];
const TIP_MS = 6000;

export function ConnectionLost({trouble, onRetry}: {trouble: boolean; onRetry: () => void}) {
    const [tips] = useState(() => (isDesktop() ? [...DESKTOP_TIPS, ...TIPS] : TIPS));
    const [index, setIndex] = useState(() => Math.floor(Math.random() * tips.length));
    const [fading, setFading] = useState(false);
    const [offline, setOffline] = useState(() => typeof navigator !== "undefined" && navigator.onLine === false);

    // Tips, one after the other, faded unless motion is reduced
    useEffect(() => {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        let fade: ReturnType<typeof setTimeout> | undefined;
        const timer = setInterval(() => {
            if (reduced) return setIndex(i => (i + 1) % tips.length);
            setFading(true);
            fade = setTimeout(() => {
                setIndex(i => (i + 1) % tips.length);
                setFading(false);
            }, 400);
        }, TIP_MS);
        return () => {
            clearInterval(timer);
            if (fade) clearTimeout(fade);
        };
    }, [tips.length]);

    useEffect(() => {
        const update = () => setOffline(navigator.onLine === false);
        window.addEventListener("online", update);
        window.addEventListener("offline", update);
        return () => {
            window.removeEventListener("online", update);
            window.removeEventListener("offline", update);
        };
    }, []);

    const status = offline
        ? "Pas de connexion à Internet. Solar se reconnectera dès son retour."
        : trouble ? "Serveur injoignable. Nouvelle tentative automatique…" : "Connexion au serveur…";

    return (
        <div className="fixed inset-0 z-[1000] flex select-none flex-col bg-background text-foreground"
             role="dialog" aria-modal="true" aria-label="Connexion à Solar perdue">
            <main className="flex flex-1 flex-col items-center justify-center gap-7 px-4 py-6 text-center">
                <SolarSymbol className="h-16 w-16 motion-safe:animate-[solar-pulse_1.2s_ease-in-out_infinite_alternate]" title=""/>

                <section className="min-h-[4.5em] max-w-[360px]" aria-label="Astuce">
                    <p className="mb-1.5 text-[0.7rem] font-bold uppercase tracking-[0.08em] text-[#3b7037] dark:text-main">
                        Le saviez-vous ?
                    </p>
                    <p className={`text-[0.9rem] leading-relaxed transition-opacity duration-400 motion-reduce:transition-none ${fading ? "opacity-0" : "opacity-100"}`}>
                        {tips[index]}
                    </p>
                </section>

                <p className="min-h-[1.4em] text-[0.8rem] text-muted-foreground" role="status" aria-live="polite">{status}</p>
            </main>

            {/* Once it lasts: what to check, and trying again without waiting */}
            {(trouble || offline) && (
                <footer className="px-4 pb-8 text-center motion-safe:animate-[solar-rise_0.4s_ease-out]">
                    <p className="mb-1 text-[0.85rem] font-semibold">Des difficultés de connexion ?</p>
                    <p className="mb-3 text-[0.8rem] text-muted-foreground">Vérifiez votre connexion à Internet. Solar réessaie tout seul.</p>
                    <button type="button" onClick={onRetry}
                            className="rounded-md bg-main px-4 py-2 text-[0.85rem] font-semibold text-[#202020] hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground">
                        Réessayer maintenant
                    </button>
                </footer>
            )}
            <style>{`
                @keyframes solar-pulse { from { transform: scale(1); } to { transform: scale(1.15); } }
                @keyframes solar-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
            `}</style>
        </div>
    );
}
