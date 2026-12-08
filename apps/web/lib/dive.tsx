"use client";

import Link from "next/link";
import {useRouter} from "next/navigation";
import type {ComponentProps, MouseEvent} from "react";

/*
 * « Plonger » dans une écoute from « Suivi de permanence »: the écoute's card grows into the écoute's
 * page while the board zooms away behind it; the way back plays it the other way, the page shrinking
 * into the écoute's card on the board. The browser's View Transitions API, on the page's main region
 * only (the sidebar stays put); without it, or with reduced motion, a plain navigation.
 *
 * The cards: any element with `data-dive-target={channelId}` (the largest one shown is taken).
 * The écoute's page tells it is there with `data-dive-page`. CSS: globals.css, « dive ».
 */

type Router = ReturnType<typeof useRouter>;
type Box = { top: number; left: number; right: number; bottom: number };

const BOARD = "/app/live";

const canDive = () => typeof document !== "undefined" && "startViewTransition" in document
    && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Waits for `find` to give something, `ms` at most. A timer, not frames: the browser doesn't paint,
 * nor run animation frames, while a transition waits for the new page.
 */
function waitFor<T>(find: () => T | null | undefined, ms: number): Promise<T | null> {
    const until = performance.now() + ms;
    return new Promise(resolve => {
        const tick = () => {
            const found = find();
            if (found) return resolve(found);
            if (performance.now() > until) return resolve(null);
            setTimeout(tick, 16);
        };
        tick();
    });
}

/**
 * The card's place within the main region: where the page opens from (clip-path) and the zoom's
 * centre. Written out as a style sheet, in pixels: custom properties don't reach the keyframes of the
 * transition's pseudo-elements.
 */
function place(card: Box | null) {
    const main = document.getElementById("contenu")?.getBoundingClientRect()
        ?? {top: 0, left: 0, right: window.innerWidth, bottom: window.innerHeight};
    const w = main.right - main.left, h = main.bottom - main.top;
    // Not on screen: a card in the middle
    const c = card ?? {top: main.top + h * .3, bottom: main.bottom - h * .3, left: main.left + w * .3, right: main.right - w * .3};
    const px = (v: number, max: number) => `${Math.round(Math.min(Math.max(v, 0), max))}px`;
    const inset = `inset(${px(c.top - main.top, h)} ${px(main.right - c.right, w)} ${px(main.bottom - c.bottom, h)} ${px(c.left - main.left, w)} round 12px)`;
    const origin = `${Math.round((c.left + c.right) / 2 - main.left)}px ${Math.round((c.top + c.bottom) / 2 - main.top)}px`;
    let sheet = document.getElementById("dive-place");
    if (!sheet) {
        sheet = document.createElement("style");
        sheet.id = "dive-place";
        document.head.appendChild(sheet);
    }
    sheet.textContent = `
html[data-dive]::view-transition-old(dive), html[data-dive]::view-transition-new(dive) { transform-origin: ${origin}; }
@keyframes dive-open { from { clip-path: ${inset}; transform: scale(.94); opacity: .5; } 45% { opacity: 1; } to { clip-path: inset(0 round 0); transform: none; } }`;
}

/** The écoute's largest card on screen */
function cardOf(channelId: string): Element | null {
    let best: Element | null = null, area = 0;
    for (const el of document.querySelectorAll(`[data-dive-target="${CSS.escape(channelId)}"]`)) {
        const r = el.getBoundingClientRect();
        if (r.width && r.height && r.bottom > 0 && r.top < window.innerHeight && r.width * r.height > area) {
            best = el;
            area = r.width * r.height;
        }
    }
    return best;
}

/*
 * The messages on screen on both sides (the card's, `data-dive-msg`; the écoute's page, `message-<id>`)
 * share a name for the transition: each one moves from where it was to where it is now, instead of
 * fading with its page. Named only while it runs, and only those seen (in their scrolling area).
 */
const MESSAGE_CLASS = "dive-msg";
let named: HTMLElement[] = [];

function messagesIn(scope: Element | null): [string, HTMLElement][] {
    if (!scope) return [];
    const page = scope.matches("[data-dive-page]");
    const area = (scope.querySelector(page ? "[role=log]" : "[data-dive-scroll]") ?? scope).getBoundingClientRect();
    const list: [string, HTMLElement][] = [];
    for (const el of scope.querySelectorAll<HTMLElement>(page ? '[data-slot="message"][id^="message-"]' : "[data-dive-msg]")) {
        const r = el.getBoundingClientRect();
        if (!r.height || r.bottom <= area.top || r.top >= area.bottom || r.right <= area.left || r.left >= area.right) continue;
        list.push([page ? el.id.slice("message-".length) : el.dataset.diveMsg ?? "", el]);
    }
    return list.filter(([id]) => id);
}

/** Names these messages (only those in `among`, if given); the ids named */
function nameMessages(list: [string, HTMLElement][], among?: Set<string>) {
    const ids = new Set<string>();
    for (const [id, el] of list) {
        if (among && !among.has(id)) continue;
        el.style.setProperty("view-transition-name", `dive-msg-${id}`);
        el.style.setProperty("view-transition-class", MESSAGE_CLASS);
        named.push(el);
        ids.add(id);
    }
    return ids;
}

function unnameMessages() {
    for (const el of named) {
        el.style.removeProperty("view-transition-name");
        el.style.removeProperty("view-transition-class");
    }
    named = [];
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function run(direction: "in" | "out", update: () => Promise<void>) {
    const html = document.documentElement;
    html.dataset.dive = direction;
    const transition = (document as Document & { startViewTransition: (cb: () => Promise<void>) => { finished: Promise<void> } })
        .startViewTransition(update);
    transition.finished.catch(() => undefined).finally(() => {
        unnameMessages();
        if (html.dataset.dive === direction) delete html.dataset.dive;
    });
}

/** Into the écoute, from its card */
export function diveIn(router: Router, channelId: string, from?: Element | null) {
    const href = `/app/ticket/${channelId}`;
    if (!canDive()) return router.push(href);
    const card = from ?? cardOf(channelId);
    place(card?.getBoundingClientRect() ?? null);
    unnameMessages();
    const shown = nameMessages(messagesIn(card));
    run("in", async () => {
        router.push(href);
        const page = await waitFor(() => (location.pathname === href ? document.querySelector("[data-dive-page]") : null), 2500);
        if (!page || !shown.size) return;
        // Its messages, once loaded and scrolled to the last one
        if (await waitFor(() => page.querySelector('[data-slot="message"]'), 1500)) await pause(50);
        nameMessages(messagesIn(page), shown);
    });
}

/** Back to « Suivi de permanence », into the écoute's card */
export function diveOut(router: Router, channelId: string) {
    if (!canDive()) return router.push(BOARD);
    unnameMessages();
    const shown = nameMessages(messagesIn(document.querySelector("[data-dive-page]")));
    run("out", async () => {
        router.push(BOARD);
        const card = await waitFor(() => (location.pathname === BOARD ? cardOf(channelId) : null), 1500);
        place(card?.getBoundingClientRect() ?? null);
        if (!card || !shown.size) return;
        // The column's messages, once loaded and scrolled to the last one
        if (card.querySelector("[data-dive-scroll]") && await waitFor(() => card.querySelector("[data-dive-msg]"), 800)) await pause(50);
        nameMessages(messagesIn(card), shown);
    });
}

/**
 * A link to an écoute that dives into it from the card around it (`data-dive-target`). A click with
 * a modifier (new tab…) stays a plain link.
 */
export function DiveLink({channelId, onClick, ...props}: Omit<ComponentProps<typeof Link>, "href"> & { channelId: string }) {
    const router = useRouter();
    return (
        <Link {...props} href={`/app/ticket/${channelId}`} onClick={(e: MouseEvent<HTMLAnchorElement>) => {
            onClick?.(e);
            if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !canDive()) return;
            e.preventDefault();
            diveIn(router, channelId, e.currentTarget.closest("[data-dive-target]"));
        }}/>
    );
}
