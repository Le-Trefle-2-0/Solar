"use client"

import {type ReactNode, useEffect} from "react"
import {usePathname} from "next/navigation";
import {ThemeProvider} from "next-themes";
import {Toaster} from "sonner";
import {applyAccessibility, readAccessibility} from "@/lib/accessibility";

/**
 * Where the chosen appearance applies: the app. The public site, sign-in and the callers' voice page
 * (/vocal) stay light.
 */
const themed = (pathname: string | null) => !!pathname && pathname.startsWith("/app");

export function Providers({children}: { children: ReactNode }) {
    const pathname = usePathname();
    // The <head> script sets the display preferences before the first paint; React may reset the
    // attributes of <html> when it takes over the page, so they are set again here
    useEffect(() => applyAccessibility(readAccessibility()), []);
    return (
        // Light by default; "system" follows the computer's setting (Paramètres > Apparence)
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem storageKey="solar-theme"
                       forcedTheme={themed(pathname) ? undefined : "light"} disableTransitionOnChange
                       // Its script runs from the server's HTML, before the first paint. In the browser React
                       // would warn about a <script> in a component: there it is only inert text
                       scriptProps={{type: typeof window === "undefined" ? "text/javascript" : "text/plain"}}>
            {children}
            <Toaster richColors position="top-center"/>
        </ThemeProvider>
    )
}
