"use client";

import {type RefObject, useLayoutEffect} from "react";

/** The element that scrolls the page around `el`: its nearest scrolling parent, otherwise the document */
function scrollerOf(el: HTMLElement): HTMLElement {
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        const overflow = getComputedStyle(parent).overflowY;
        if (overflow === "auto" || overflow === "scroll") return parent;
    }
    return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

/**
 * The height left to `ref`'s element so that the page fits the screen: the screen's height less what
 * is above it and the room kept below it, measured where the page is unscrolled. Set as the CSS variable
 * `--fit-height` on the element (in px) and kept up to date when the window or the page around it
 * changes size; the element's children use it (e.g. `max-h-[var(--fit-height)]`) to scroll inside
 * themselves rather than make the whole page scroll. `ready`: the element is rendered (not a loading state).
 */
export function useFitToScreen(ref: RefObject<HTMLElement | null>, {min = 320, ready = true} = {}) {
    useLayoutEffect(() => {
        const el = ref.current;
        if (!ready || !el) return;
        const scroller = scrollerOf(el);
        const fit = () => {
            const box = el.getBoundingClientRect();
            const frame = scroller === document.scrollingElement || scroller === document.documentElement
                ? {top: 0, height: window.innerHeight}
                : {top: scroller.getBoundingClientRect().top, height: scroller.clientHeight};
            const above = box.top - frame.top + scroller.scrollTop;
            // The room below: the bottom paddings and borders of the boxes around it, up to the scroller
            let below = parseFloat(getComputedStyle(el).marginBottom) || 0;
            for (let parent = el.parentElement; parent; parent = parent.parentElement) {
                const style = getComputedStyle(parent);
                below += (parseFloat(style.paddingBottom) || 0) + (parseFloat(style.borderBottomWidth) || 0);
                if (parent === scroller) break;
            }
            el.style.setProperty("--fit-height", `${Math.max(min, Math.floor(frame.height - above - below))}px`);
        };
        fit();
        const observer = new ResizeObserver(fit);
        observer.observe(scroller);
        if (el.parentElement) observer.observe(el.parentElement);
        window.addEventListener("resize", fit);
        return () => {
            observer.disconnect();
            window.removeEventListener("resize", fit);
        };
    }, [ref, min, ready]);
}
