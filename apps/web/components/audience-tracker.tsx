"use client";

import {useEffect, useRef} from "react";
import {usePathname} from "next/navigation";
import {campaignOf, isCountedPath, referrerHost, VISIT_IDLE_MS} from "@/lib/audience/classify";
import {AUDIENCE_OPTOUT_EVENT, audienceRefused} from "@/lib/audience/optout";

/**
 * Audience du site: counts the pages of the public site, without cookie and without anything sent
 * to another company. A visit is a random id kept in this tab only (sessionStorage, forgotten when
 * the tab closes, renewed after 30 minutes without a page), the pages seen in order and how long
 * each stayed on screen. The browser keeps the rest to itself: only the referring site's host
 * leaves it (never its page), only the campaign parameters of the address (never the rest of it).
 * Nothing in the volunteers' space, the sign-in pages or a call; nothing when the visitor refused.
 *
 * Nothing either before a sign of a person: robots that run the pages' scripts (search engines,
 * scrapers, link previews) load a page and leave. The visit's first page is sent once the visitor
 * touches, scrolls, moves the mouse or presses a key, or has had the page on screen for 8 seconds;
 * the next pages of that visit, at once.
 */

export const AUDIENCE_VISIT_KEY = "trefle-visit";
export const AUDIENCE_PULSE_ENDPOINT = "/api/pulse";
const HUMAN_EVENTS = ["pointerdown", "pointermove", "touchstart", "keydown", "scroll", "wheel"] as const;
/** Time on screen that counts as reading when the visitor does nothing else */
const READING_MS = 8_000;

type VisitState = {id: string; n: number; last: number; human?: boolean};
let memoryVisit: VisitState | null = null;

function newId(): string {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

function readVisit(now: number): VisitState {
    let saved: VisitState | null = memoryVisit;
    try {
        saved = JSON.parse(window.sessionStorage.getItem(AUDIENCE_VISIT_KEY) ?? "null") ?? memoryVisit;
    } catch {
        // No storage (private browsing): this page's memory only
    }
    if (!saved || typeof saved.id !== "string" || now - saved.last > VISIT_IDLE_MS) return {id: newId(), n: 0, last: now};
    return saved;
}

function saveVisit(state: VisitState) {
    memoryVisit = state;
    try {
        window.sessionStorage.setItem(AUDIENCE_VISIT_KEY, JSON.stringify(state));
    } catch {
        // Kept in memory above
    }
}

function send(body: object) {
    const data = JSON.stringify(body);
    try {
        if (navigator.sendBeacon?.(AUDIENCE_PULSE_ENDPOINT, new Blob([data], {type: "text/plain"}))) return;
    } catch {
        // Falls back below
    }
    void fetch(AUDIENCE_PULSE_ENDPOINT, {method: "POST", body: data, keepalive: true, headers: {"Content-Type": "text/plain"}}).catch(() => {});
}

export default function AudienceTracker() {
    const pathname = usePathname();
    // The page on screen: its place in the visit, and the time it has been visible
    const page = useRef<{v: string; n: number; visibleSince: number | null; ms: number} | null>(null);

    useEffect(() => {
        const flush = () => {
            const p = page.current;
            if (!p) return;
            const ms = p.ms + (p.visibleSince !== null ? Date.now() - p.visibleSince : 0);
            if (ms > 0) send({k: "leave", v: p.v, n: p.n, ms: Math.round(ms)});
        };
        const onVisibility = () => {
            const p = page.current;
            if (!p) return;
            if (document.visibilityState === "hidden") {
                if (p.visibleSince !== null) p.ms += Date.now() - p.visibleSince;
                p.visibleSince = null;
                flush();
            } else {
                p.visibleSince = Date.now();
                // Back after a long time: the visit is kept alive for its next page
                const state = readVisit(Date.now());
                if (state.id === p.v) saveVisit({...state, last: Date.now()});
            }
        };
        const onRefuse = () => {
            if (audienceRefused()) page.current = null;
        };
        document.addEventListener("visibilitychange", onVisibility);
        window.addEventListener("pagehide", flush);
        window.addEventListener(AUDIENCE_OPTOUT_EVENT, onRefuse);
        return () => {
            document.removeEventListener("visibilitychange", onVisibility);
            window.removeEventListener("pagehide", flush);
            window.removeEventListener(AUDIENCE_OPTOUT_EVENT, onRefuse);
        };
    }, []);

    useEffect(() => {
        if (!pathname || !isCountedPath(pathname) || audienceRefused()) return;
        const now = Date.now();
        const state = readVisit(now);
        const n = state.n + 1;
        let sent = false;
        const begin = () => {
            if (sent || audienceRefused()) return;
            sent = true;
            const at = Date.now();
            saveVisit({id: state.id, n, last: at, human: true});
            const first = n === 1;
            const campaign = first ? campaignOf(window.location.search) : null;
            send({
                k: "view",
                v: state.id,
                n,
                p: pathname,
                ...(first ? {
                    r: referrerHost(document.referrer, [window.location.hostname]),
                    us: campaign?.source ?? null,
                    um: campaign?.medium ?? null,
                    uc: campaign?.campaign ?? null,
                    ads: campaign?.ads ?? false,
                    tz: Intl.DateTimeFormat().resolvedOptions().timeZone ?? null,
                    l: navigator.language ?? null,
                } : {}),
            });
            // Its time on screen counts from when it was shown, the wait included
            page.current = {v: state.id, n, visibleSince: document.visibilityState === "visible" ? at : null, ms: Math.max(0, visibleBefore)};
        };

        // A visit already shown to be a person's: this page counts at once
        let visibleBefore = 0;
        if (state.human) {
            begin();
        } else {
            saveVisit({...state, last: now});
        }
        const onHuman = () => {
            stop();
            begin();
        };
        let lastTick = Date.now();
        const timer = sent ? null : window.setInterval(() => {
            const t = Date.now();
            if (document.visibilityState === "visible") visibleBefore += t - lastTick;
            lastTick = t;
            if (visibleBefore >= READING_MS) onHuman();
        }, 1_000);
        function stop() {
            if (timer !== null) window.clearInterval(timer);
            for (const e of HUMAN_EVENTS) window.removeEventListener(e, onHuman, true);
        }
        if (!sent) for (const e of HUMAN_EVENTS) window.addEventListener(e, onHuman, {capture: true, passive: true});

        return () => {
            stop();
            // The next page replaces this one: its time on screen is sent now
            const p = page.current;
            if (!p || p.v !== state.id || p.n !== n) return;
            const ms = p.ms + (p.visibleSince !== null ? Date.now() - p.visibleSince : 0);
            if (ms > 0) send({k: "leave", v: p.v, n: p.n, ms: Math.round(ms)});
            page.current = null;
        };
    }, [pathname]);

    return null;
}
