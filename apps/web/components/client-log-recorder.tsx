"use client";

import {useEffect} from "react";
import {usePathname} from "next/navigation";
import {installClientLog, record} from "@/lib/client-log";

// As early as this module loads in the browser: the first errors of the page are kept too
installClientLog();

/** Keeps the app's last log lines and the pages visited, for a bug report (lib/client-log.ts) */
export function ClientLogRecorder() {
    const pathname = usePathname();
    useEffect(() => {
        record("navigation", [pathname]);
    }, [pathname]);
    return null;
}
