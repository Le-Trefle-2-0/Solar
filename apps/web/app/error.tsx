"use client";

import {usePathname} from "next/navigation";
import {CrashView} from "@/components/errors/crash-view";

/**
 * A page of the public site that broke, or Solar's own frame (app/app/layout.tsx), such as with the database
 * down. Without the site's header: it may be what broke.
 */
export default function ErrorPage({error, retry}: {error: unknown; retry: () => void}) {
    const inApp = usePathname()?.startsWith("/app") ?? false;
    return (
        <main id="contenu" className="flex min-h-svh flex-1 items-center">
            <CrashView error={error} retry={retry} inApp={inApp}/>
        </main>
    );
}
