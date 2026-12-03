"use client";

import {useEffect, useState} from "react";
import {Clock, PhoneCall} from "lucide-react";
import {cn} from "@/lib/utils";

/**
 * How long an écoute has been open, and how long its voice call has lasted (#336), so long
 * calls are noticed. Updated every 30 seconds.
 */

/** "8 min", "1 h 05" */
export function formatDuration(ms: number): string {
    const minutes = Math.max(0, Math.floor(ms / 60_000));
    if (minutes < 60) return `${minutes} min`;
    return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
}

/** A voice call past this long is shown in amber, past twice that in red. */
export const LONG_CALL_MS = 45 * 60_000;

export function useNow(intervalMs = 30_000): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), intervalMs);
        return () => clearInterval(timer);
    }, [intervalMs]);
    return now;
}

export function TicketTimers({openedAt, callStartedAt, className}: {
    openedAt: string | Date | null | undefined;
    /** Set while the écoute is a voice call */
    callStartedAt?: string | Date | null;
    className?: string;
}) {
    const now = useNow();
    if (!openedAt) return null;
    const opened = now - new Date(openedAt).getTime();
    const call = callStartedAt ? now - new Date(callStartedAt).getTime() : null;
    return (
        <div className={cn("flex flex-wrap items-center gap-1.5 text-xs", className)}>
            <span className="inline-flex items-center gap-1 rounded-md border bg-background/80 px-2 py-1 backdrop-blur-sm"
                  title={`Ouverte le ${new Date(openedAt).toLocaleString("fr-FR", {dateStyle: "short", timeStyle: "short"})}`}>
                <Clock className="size-3.5 text-muted-foreground" aria-hidden/>
                <span>Ouverte depuis <strong className="font-semibold tabular-nums">{formatDuration(opened)}</strong></span>
            </span>
            {call !== null && (
                <span className={cn("inline-flex items-center gap-1 rounded-md border px-2 py-1 backdrop-blur-sm",
                    call >= 2 * LONG_CALL_MS ? "border-destructive/50 bg-destructive/10 text-destructive"
                        : call >= LONG_CALL_MS ? "border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                            : "bg-background/80")}>
                    <PhoneCall className="size-3.5" aria-hidden/>
                    <span>Appel depuis <strong className="font-semibold tabular-nums">{formatDuration(call)}</strong></span>
                </span>
            )}
        </div>
    );
}
