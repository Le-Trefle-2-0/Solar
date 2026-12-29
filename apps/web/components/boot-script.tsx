"use client";

/**
 * A script of the root layout that runs from the server's HTML, before the first paint. When Next
 * builds the page in the browser (a page refused or not found in /app), React would warn about a
 * <script> in a component, which it never runs anyway: there it is only inert text, as for the
 * theme's own script (app/providers.tsx).
 */
export function BootScript({id, code}: {id: string; code: string}) {
    return <script id={id} type={typeof window === "undefined" ? "text/javascript" : "text/plain"} suppressHydrationWarning
                   dangerouslySetInnerHTML={{__html: code}}/>;
}
