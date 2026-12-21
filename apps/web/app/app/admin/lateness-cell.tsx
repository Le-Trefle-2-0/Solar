"use client";

import {useState} from "react";
import {Clock} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {excuseLatenessAction} from "@/app/actions/users";
import type {Lateness} from "@/lib/interface";
import {cn} from "@/lib/utils";

/** Lateness that counts: not excused */
export const latenessCount = (list: Lateness[] | undefined) => (list ?? []).filter(l => !l.excused).length;

const day = (t: number) => new Date(t).toLocaleDateString("fr-FR", {weekday: "short", day: "numeric", month: "short"});
const time = (t: number) => new Date(t).toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit"});

/** How late: « arrivé·e à 20:25 (25 min) », or never joined */
function arrival(l: Lateness): string {
    if (l.arrivedAt === null) return "Jamais arrivé·e";
    const minutes = Math.round((l.arrivedAt - l.start) / 60_000);
    return `Arrivé·e à ${time(l.arrivedAt)} (${minutes} min)`;
}

/**
 * The Retards column (#40): how many times in 12 months the volunteer had not joined a permanence
 * 10 minutes after its start; opened, the permanences, with a way to excuse one (forgot to join).
 */
export function LatenessCell({name, lateness, onChange}: {
    name: string;
    lateness: Lateness[];
    onChange: (lateness: Lateness[]) => void;
}) {
    const [busy, setBusy] = useState<string | null>(null);
    const count = latenessCount(lateness);
    if (!lateness.length) return <span className="text-muted-foreground">—</span>;

    const toggle = async (l: Lateness) => {
        setBusy(l.id);
        const res = await excuseLatenessAction(l.id, !l.excused);
        setBusy(null);
        if ("error" in res) return toast.error(res.error);
        onChange(lateness.map(x => (x.id === l.id ? {...x, excused: !l.excused} : x)));
    };

    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button variant="ghost" size="sm" className={cn("h-7 gap-1 px-2 tabular-nums", count >= 3 && "text-amber-700 dark:text-amber-400")}
                        aria-label={`${count} retard${count > 1 ? "s" : ""} en 12 mois, voir le détail`}>
                    <Clock className="size-3.5"/> {count}
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-80 p-0" align="center">
                <p className="border-b px-3 py-2 text-sm font-medium">
                    Retards de {name} <span className="font-normal text-muted-foreground">· 12 derniers mois</span>
                </p>
                <ul className="max-h-72 divide-y overflow-y-auto">
                    {lateness.map(l => (
                        <li key={l.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                            <div className={cn("min-w-0", l.excused && "text-muted-foreground line-through")}>
                                <p className="truncate first-letter:uppercase">{day(l.start)} · {time(l.start)} · {l.title}</p>
                                <p className="text-xs text-muted-foreground">{arrival(l)}</p>
                            </div>
                            <Button variant="outline" size="sm" className="h-7 shrink-0 px-2 text-xs" disabled={busy === l.id}
                                    onClick={() => void toggle(l)}>
                                {l.excused ? "Compter" : "Excuser"}
                            </Button>
                        </li>
                    ))}
                </ul>
                <p className="border-t px-3 py-2 text-xs text-muted-foreground">
                    Compté quand la personne inscrite n&apos;a pas rejoint la permanence 10 minutes après son début.
                    Un retard excusé reste listé sans être compté.
                </p>
            </PopoverContent>
        </Popover>
    );
}
