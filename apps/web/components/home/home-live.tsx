"use client";

import {useEffect, useRef, useState} from "react";
import {useRouter} from "next/navigation";
import {useSocket} from "@/context/Socket";

/** What changes the home page: a new or taken écoute, presences, mentions, private messages. */
const EVENTS = ["ticketOpened", "updateRequest", "ticketStatusUpdate", "ticketClosed", "presenceUpdate", "mention", "directMessage"];
/** At most one refresh this often, however many events arrive. */
const MIN_GAP_MS = 2000;

/** Reads the page again when something it shows changes, and every minute (times, ends). */
export function HomeLiveRefresh() {
    const router = useRouter();
    const {socket} = useSocket();
    const last = useRef(0);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        const refresh = () => {
            const wait = Math.max(0, last.current + MIN_GAP_MS - Date.now());
            if (timer.current) return;
            timer.current = setTimeout(() => {
                timer.current = null;
                last.current = Date.now();
                router.refresh();
            }, wait);
        };
        const minute = setInterval(refresh, 60_000);
        for (const e of EVENTS) socket?.on(e, refresh);
        return () => {
            clearInterval(minute);
            for (const e of EVENTS) socket?.off(e, refresh);
            if (timer.current) clearTimeout(timer.current);
        };
    }, [socket, router]);

    return null;
}

/**
 * How far the permanence has gone, moving on its own. It starts from the server's time (`at`), so
 * the page the browser takes over is the one the server sent (no hydration mismatch), then
 * follows the browser's clock.
 */
export function PermanenceProgress({start, end, at}: {start: number; end: number; at: number}) {
    const [now, setNow] = useState(at);
    useEffect(() => {
        const first = setTimeout(() => setNow(Date.now()), 0);
        const timer = setInterval(() => setNow(Date.now()), 30_000);
        return () => {
            clearTimeout(first);
            clearInterval(timer);
        };
    }, []);
    const total = Math.max(1, end - start);
    const done = Math.min(1, Math.max(0, (now - start) / total));
    const left = Math.max(0, end - now);
    const hours = Math.floor(left / 3_600_000);
    const minutes = Math.round((left % 3_600_000) / 60_000);
    const remaining = now < start
        ? "Commence bientôt"
        : left === 0 ? "Terminée" : `Encore ${hours ? `${hours} h ` : ""}${String(minutes).padStart(hours ? 2 : 1, "0")} min`;
    return (
        <div className="space-y-1.5">
            <div className="h-2 overflow-hidden rounded-full bg-foreground/10" role="progressbar"
                 aria-label="Avancement de la permanence" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(done * 100)}>
                <div className="h-full rounded-full bg-main transition-[width] duration-700" style={{width: `${done * 100}%`}}/>
            </div>
            <p className="text-xs text-muted-foreground">{remaining}</p>
        </div>
    );
}
