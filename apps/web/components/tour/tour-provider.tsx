"use client";

import React, {createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import {createPortal} from "react-dom";
import {usePathname, useRouter} from "next/navigation";
import {MousePointerClick} from "lucide-react";
import {Button} from "@/components/ui/button";
import {useSidebar} from "@/components/ui/sidebar";
import {completeOnboardingAction} from "@/app/actions/onboarding";
import {DEMO_PATH, type TourEvent, type TourStep, tourSteps} from "@/lib/onboarding";
import {cn} from "@/lib/utils";

/**
 * The guided tour (lib/onboarding.ts): the element of each step stands out, the rest of the screen
 * is greyed and cannot be clicked, and a card says what to do. A step goes on with "Suivant", with
 * a click on its element, or when the demonstration écoute says the volunteer did what was asked.
 * Kept for the tab while it is reloaded (sessionStorage).
 */

const STORAGE_KEY = "solar.tour";
/** A modal of the app (Radix), not the phone's menu */
const FOREIGN_MODAL = ':is([role="dialog"], [role="alertdialog"])[data-state="open"]:not([data-mobile="true"])';
/** Around the element shown, px */
const PAD = 6;
const GAP = 12;
/** A step whose element never shows: skipped (optional) or shown as a card in the middle */
const OPTIONAL_WAIT_MS = 2500;
const WAIT_MS = 6000;

interface TourValue {
    active: boolean;
    /** The demonstration écoute is in the menu */
    demoInMenu: boolean;
    /** The step shown (its id), if any */
    stepId: string | null;
    start: () => void;
    emit: (event: TourEvent) => void;
}

const TourContext = createContext<TourValue>({active: false, demoInMenu: false, stepId: null, start: () => undefined, emit: () => undefined});

export const useTour = () => useContext(TourContext);

type Rect = {top: number; left: number; width: number; height: number};

const sameRect = (a: Rect | null, b: Rect | null) =>
    a === b || (!!a && !!b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height);

/** The union of the elements found, as shown on screen; null when none is */
function measure(selectors: string[]): {rect: Rect; elements: Element[]} | null {
    const elements = selectors.flatMap(s => [...document.querySelectorAll(s)])
        .filter(e => !e.closest("[inert]") && e.getClientRects().length > 0);
    if (!elements.length) return null;
    const rects = elements.map(e => e.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0);
    if (!rects.length) return null;
    const top = Math.min(...rects.map(r => r.top)), left = Math.min(...rects.map(r => r.left));
    const bottom = Math.max(...rects.map(r => r.bottom)), right = Math.max(...rects.map(r => r.right));
    return {
        rect: {top: Math.round(top - PAD), left: Math.round(left - PAD), width: Math.round(right - left + 2 * PAD), height: Math.round(bottom - top + 2 * PAD)},
        elements,
    };
}

/** Where the card goes: below, above, right or left of the element, in the screen */
function placeCard(rect: Rect | null, card: {width: number; height: number}): React.CSSProperties {
    const W = window.innerWidth, H = window.innerHeight;
    const clampX = (x: number) => Math.max(GAP, Math.min(x, W - card.width - GAP));
    const clampY = (y: number) => Math.max(GAP, Math.min(y, H - card.height - GAP));
    if (!rect) return {left: clampX((W - card.width) / 2), top: clampY((H - card.height) / 2)};
    const bottom = rect.top + rect.height, right = rect.left + rect.width;
    if (bottom + GAP + card.height <= H) return {top: bottom + GAP, left: clampX(rect.left + rect.width / 2 - card.width / 2)};
    if (rect.top - GAP - card.height >= 0) return {top: rect.top - GAP - card.height, left: clampX(rect.left + rect.width / 2 - card.width / 2)};
    if (right + GAP + card.width <= W) return {left: right + GAP, top: clampY(rect.top + rect.height / 2 - card.height / 2)};
    if (rect.left - GAP - card.width >= 0) return {left: rect.left - GAP - card.width, top: clampY(rect.top + rect.height / 2 - card.height / 2)};
    return {left: clampX((W - card.width) / 2), top: H - card.height - GAP};
}

export function TourProvider({needsTwoFactor, permissions, autoStart, children}: {
    needsTwoFactor: boolean;
    /** The member's effective permissions: the tour follows what they may do (lib/onboarding.ts) */
    permissions: readonly string[];
    autoStart: boolean;
    children: React.ReactNode;
}) {
    const router = useRouter();
    const pathname = usePathname();
    const {isMobile, setOpenMobile} = useSidebar();
    // Keyed by their content: the layout gives a new array at each render
    const permissionsKey = permissions.join(",");
    const steps = useMemo(() => tourSteps({needsTwoFactor, permissions: permissionsKey ? permissionsKey.split(",") : []}), [needsTwoFactor, permissionsKey]);
    const [index, setIndex] = useState<number | null>(null);
    const step: TourStep | null = index === null ? null : steps[index] ?? null;

    // A tour under way in this tab (reloaded), or the first sign-in's: once the page has settled
    useEffect(() => {
        const timer = window.setTimeout(() => {
            const saved = Number(sessionStorage.getItem(STORAGE_KEY));
            if (sessionStorage.getItem(STORAGE_KEY) !== null && Number.isInteger(saved) && saved >= 0) setIndex(Math.min(saved, steps.length - 1));
            else if (autoStart) setIndex(0);
        }, 400);
        return () => window.clearTimeout(timer);
    }, [autoStart, steps.length]);

    useEffect(() => {
        // Kept for a reload; removed only when the tour ends (at mount, the saved step is still to be read)
        if (index !== null) sessionStorage.setItem(STORAGE_KEY, String(index));
    }, [index]);

    const finish = useCallback(() => {
        setIndex(null);
        sessionStorage.removeItem(STORAGE_KEY);
        // A failure only means the tour comes back at the next visit
        void completeOnboardingAction();
        if (isMobile) setOpenMobile(false);
        if (window.location.pathname === DEMO_PATH) router.push("/app");
    }, [isMobile, setOpenMobile, router]);

    const next = useCallback(() => {
        if (index === null) return;
        if (index + 1 >= steps.length) finish();
        else setIndex(index + 1);
    }, [index, steps.length, finish]);

    const start = useCallback(() => {
        if (window.location.pathname !== "/app") router.push("/app");
        setIndex(0);
    }, [router]);

    const emit = useCallback((event: TourEvent) => {
        if (step && typeof step.action === "object" && step.action.event === event) next();
    }, [step, next]);

    // The step's page, and on a phone the menu (a panel there) open or closed
    useEffect(() => {
        if (!step) return;
        if (step.path && pathname !== step.path) router.push(step.path);
        if (isMobile) setOpenMobile(!!step.inMenu);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- on each step only, not on each page change
    }, [step, isMobile]);

    // Following the element: found (waited for), then measured at each frame (scrolling, animations)
    const [rect, setRect] = useState<Rect | null>(null);
    const [missing, setMissing] = useState(false);
    const elementsRef = useRef<Element[]>([]);
    useEffect(() => {
        if (!step?.target) return;
        const startedAt = performance.now();
        let frame = 0;
        let scrolled = false;
        let current: Rect | null = null;
        const tick = () => {
            const found = measure(step.target!);
            elementsRef.current = found?.elements ?? [];
            if (found && !scrolled) {
                scrolled = true;
                const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                found.elements[0].scrollIntoView({block: "nearest", behavior: reduce ? "auto" : "smooth"});
                // Something to type in, or to click with the keyboard: it has the focus
                const first = found.elements[0];
                if (step.action !== "next" && first instanceof HTMLElement) {
                    const field = first.matches("input, textarea, a, button") ? first : first.querySelector<HTMLElement>("textarea, input, a, button");
                    field?.focus({preventScroll: true});
                }
            }
            const nextRect = found?.rect ?? null;
            if (!sameRect(current, nextRect)) {
                current = nextRect;
                setRect(nextRect);
            }
            if (!found) {
                const waited = performance.now() - startedAt;
                if (step.optional && waited > OPTIONAL_WAIT_MS) {
                    next();
                    return;
                }
                if (waited > WAIT_MS) setMissing(true);
            } else {
                setMissing(false);
            }
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => {
            cancelAnimationFrame(frame);
            setRect(null);
            setMissing(false);
        };
    }, [step, next]);

    // A click on the element: it does what it does, then the tour goes on
    useEffect(() => {
        if (step?.action !== "click") return;
        const onClick = (e: MouseEvent) => {
            if (elementsRef.current.some(el => el.contains(e.target as Node))) window.setTimeout(next, 0);
        };
        document.addEventListener("click", onClick, true);
        return () => document.removeEventListener("click", onClick, true);
    }, [step, next]);

    // Échap leaves the tour (not while another modal is open: Échap closes that one)
    useEffect(() => {
        if (!step) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape" && !document.querySelector(FOREIGN_MODAL)) finish();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [step, finish]);

    // Another modal open (documents to send, agreements, a confirmation): the tour steps aside until
    // it is closed, never covering what it asks
    const [modalOpen, setModalOpen] = useState(false);
    useEffect(() => {
        if (!step) return;
        const check = () => setModalOpen(!!document.querySelector(FOREIGN_MODAL));
        check();
        const observer = new MutationObserver(check);
        observer.observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ["data-state"]});
        return () => observer.disconnect();
    }, [step]);

    const value = useMemo(() => ({active: !!step, demoInMenu: !!step?.demo, stepId: step?.id ?? null, start, emit}), [step, start, emit]);

    return (
        <TourContext.Provider value={value}>
            {children}
            {step && index !== null && !modalOpen && (
                <TourOverlay step={step} index={index} total={steps.length} rect={step.target && !missing ? rect : null}
                             waiting={!!step.target && !rect && !missing}
                             onNext={next} onQuit={finish}
                             onLink={(href) => {
                                 finish();
                                 router.push(href);
                             }}/>
            )}
        </TourContext.Provider>
    );
}

function TourOverlay({step, index, total, rect, waiting, onNext, onQuit, onLink}: {
    step: TourStep;
    index: number;
    total: number;
    rect: Rect | null;
    /** The element is not on screen yet (the page loads) */
    waiting: boolean;
    onNext: () => void;
    onQuit: () => void;
    onLink: (href: string) => void;
}) {
    const cardRef = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState({width: 352, height: 200});
    const [mounted, setMounted] = useState(false);
    const last = index === total - 1;
    // Without its element (a card in the middle, or the element missing): "Suivant" goes on anyway
    const acts = step.action !== "next" && !!rect;

    useLayoutEffect(() => {
        const el = cardRef.current;
        if (!el) return;
        const observer = new ResizeObserver(() => setSize({width: el.offsetWidth, height: el.offsetHeight}));
        observer.observe(el);
        return () => observer.disconnect();
    }, [step]);

    useEffect(() => {
        const timer = window.setTimeout(() => setMounted(true), 0);
        return () => window.clearTimeout(timer);
    }, []);

    // A step to read: the card has the focus (one to act on gives it to its element)
    useEffect(() => {
        if (!acts) cardRef.current?.focus({preventScroll: true});
    }, [step, acts]);

    if (!mounted) return null;
    const dim = "pointer-events-auto absolute bg-transparent transition-all duration-300 motion-reduce:transition-none";
    const hole = rect && {top: rect.top, left: rect.left, width: rect.width, height: rect.height};

    return createPortal(
        <div className="fixed inset-0 z-[1000]" style={{pointerEvents: "none"}}>
            {hole ? (
                <>
                    {/* The screen greyed around the element, and not clickable */}
                    <div className={dim} style={{top: 0, left: 0, right: 0, height: Math.max(0, hole.top)}}/>
                    <div className={dim} style={{top: hole.top + hole.height, left: 0, right: 0, bottom: 0}}/>
                    <div className={dim} style={{top: hole.top, left: 0, width: Math.max(0, hole.left), height: hole.height}}/>
                    <div className={dim} style={{top: hole.top, left: hole.left + hole.width, right: 0, height: hole.height}}/>
                    <div aria-hidden className="absolute rounded-xl ring-4 ring-main transition-all duration-300 motion-reduce:transition-none motion-safe:animate-[tour-glow_1.8s_ease-in-out_infinite]"
                         style={hole}/>
                    {/* Shown, not to be used, until "Suivant" */}
                    {!acts && <div className="pointer-events-auto absolute" style={hole}/>}
                </>
            ) : (
                <div className={cn(dim, "inset-0", waiting && "bg-transparent")}/>
            )}

            <div ref={cardRef} role="dialog" aria-labelledby="tour-title" aria-describedby="tour-text" tabIndex={-1}
                 className={cn("pointer-events-auto absolute w-[min(22rem,calc(100vw-1.5rem))] rounded-xl border bg-background p-4 shadow-2xl outline-none",
                     "transition-[top,left] duration-300 motion-reduce:transition-none", waiting && "opacity-0")}
                 style={placeCard(rect, size)}>
                <p className="text-xs font-medium text-muted-foreground">Étape {index + 1} sur {total}</p>
                <h2 id="tour-title" className="mt-1 text-base font-semibold">{step.title}</h2>
                <p id="tour-text" className="mt-1.5 text-sm text-muted-foreground">{step.text}</p>
                {/* Read out at each step */}
                <p className="sr-only" aria-live="polite">{`${step.title}. ${step.text}`}</p>
                {acts && (
                    <p className="mt-3 flex items-center gap-2 rounded-md bg-main/10 px-2.5 py-1.5 text-sm font-medium text-primary">
                        <MousePointerClick className="size-4 shrink-0" aria-hidden/>
                        {step.action === "click" ? "À vous : cliquez sur l'élément en surbrillance." : "À vous de jouer."}
                    </p>
                )}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                    {!last && (
                        <Button variant="ghost" size="sm" onClick={onQuit} className="text-muted-foreground">
                            Quitter la visite
                        </Button>
                    )}
                    <div className="ml-auto flex gap-2">
                        {step.link && (
                            <Button variant="outline" size="sm" onClick={() => onLink(step.link!.href)}>{step.link.label}</Button>
                        )}
                        {!acts && (
                            <Button size="sm" onClick={last ? onQuit : onNext}>
                                {last ? "Terminer" : index === 0 ? "Commencer" : "Suivant"}
                            </Button>
                        )}
                    </div>
                </div>
            </div>
        </div>,
        document.body,
    );
}
