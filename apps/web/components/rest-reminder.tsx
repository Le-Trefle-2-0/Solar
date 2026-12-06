"use client";

import {useEffect, useState} from "react";
import Link from "next/link";
import {Leaf, X} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {dailyCheckInAction, turnOffRestReminderAction} from "@/app/actions/wellbeing";
import {parisDay} from "@/lib/rest-reminder";

const CHECKED_KEY = "solar.activeDay";

/**
 * Once a day, says the member came (only the date, theirs only), and shows the kind reminder when
 * due (lib/rest-reminder.ts): bottom left, until closed.
 */
export function RestReminder() {
    const [message, setMessage] = useState<string | null>(null);

    useEffect(() => {
        const check = () => {
            if (document.visibilityState !== "visible") return;
            const today = parisDay(Date.now());
            try {
                if (localStorage.getItem(CHECKED_KEY) === today) return;
                localStorage.setItem(CHECKED_KEY, today);
            } catch {
                // No storage: asked once per page load, the server keeps one date per day anyway
            }
            void dailyCheckInAction().then(res => res.reminder && setMessage(res.reminder), () => undefined);
        };
        check();
        // Solar left open overnight: the next day counts when it comes back to the front
        document.addEventListener("visibilitychange", check);
        return () => document.removeEventListener("visibilitychange", check);
    }, []);

    if (!message) return null;

    const turnOff = async () => {
        setMessage(null);
        const res = await turnOffRestReminderAction().catch(() => ({ok: false}));
        if (res.ok) toast.success("Ce rappel ne reviendra plus", {description: "Vous pouvez le remettre dans Paramètres › Repos."});
    };

    return (
        <aside aria-label="Un petit mot pour vous" role="status"
               className="fixed bottom-4 left-4 md:bottom-24 z-[60] w-[22rem] max-w-[calc(100vw-2rem)] rounded-2xl border bg-popover p-4 text-popover-foreground shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4">
            <button type="button" onClick={() => setMessage(null)} aria-label="Fermer"
                    className="absolute right-2 top-2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <X className="size-4" aria-hidden/>
            </button>
            <div className="flex gap-3 pr-5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                    <Leaf className="size-5" aria-hidden/>
                </span>
                <div className="space-y-3">
                    <p className="text-sm leading-relaxed">{message}</p>
                    <p className="text-xs text-muted-foreground">Ce message n&apos;est visible que par vous.</p>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button size="sm" onClick={() => setMessage(null)}>Merci</Button>
                        <Button size="sm" variant="ghost" onClick={() => void turnOff()}>Ne plus me le rappeler</Button>
                        <Link href="/app/settings?section=rest" onClick={() => setMessage(null)}
                              className="text-xs text-muted-foreground underline underline-offset-2">Mes heures calmes</Link>
                    </div>
                </div>
            </div>
        </aside>
    );
}
