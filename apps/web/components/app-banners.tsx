"use client";

import {type ReactNode, useLayoutEffect, useRef} from "react";

/**
 * The notices above an app page (demo, two-factor authentication required). Their height is given to
 * the pages that fill the screen (`h-app`, globals.css): without it, a notice pushed the
 * conversations' message box off the bottom of the screen.
 */
export function AppBanners({children}: { children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return;
        const root = document.documentElement;
        const measure = () => root.style.setProperty("--app-banners", `${element.offsetHeight}px`);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => {
            observer.disconnect();
            root.style.removeProperty("--app-banners");
        };
    }, []);
    return <div ref={ref} className="shrink-0">{children}</div>;
}
