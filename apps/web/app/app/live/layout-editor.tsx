"use client";

import {useCallback, useEffect, useRef, useState} from "react";
import {toast} from "sonner";
import {ArrowDown, ArrowUp, LayoutGrid, RotateCcw} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Switch} from "@/components/ui/switch";
import {cn} from "@/lib/utils";
import {apiFetch} from "@/lib/api";
import {
    defaultLayout, type LiveLayout, move, parseLayout, type Span, toggle, WIDGETS, type WidgetId,
} from "@/lib/live-layout";

/**
 * The board's layout of the member signed in: theirs only (never anyone else's), read from their
 * account so it is the same on each device, saved a moment after each change. `ready`: read (the
 * board waits for it, so a hidden chat never shows for an instant).
 */
export function useLiveLayout() {
    const [layout, setLayout] = useState<LiveLayout>(defaultLayout);
    const [ready, setReady] = useState(false);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => {
        let gone = false;
        apiFetch(`/v1/me/preferences/${PREFERENCE_KEY}`)
            .then((res: {value?: unknown}) => {
                if (!gone && res?.value) setLayout(parseLayout(JSON.stringify(res.value)));
            })
            .catch(() => undefined)
            .finally(() => !gone && setReady(true));
        return () => {
            gone = true;
        };
    }, []);
    // Saved after the last change of a drag or of a few clicks, and before leaving the page
    const pending = useRef<LiveLayout | null>(null);
    const flush = useCallback(() => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        const value = pending.current;
        pending.current = null;
        if (!value) return;
        apiFetch(`/v1/me/preferences/${PREFERENCE_KEY}`, {method: "PUT", body: JSON.stringify({value})})
            .catch(() => toast.error("La disposition n'a pas pu être enregistrée"));
    }, []);
    useEffect(() => flush, [flush]);
    const update = useCallback((next: LiveLayout | ((l: LiveLayout) => LiveLayout)) => {
        setLayout(current => {
            const value = typeof next === "function" ? next(current) : next;
            pending.current = value;
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(flush, 600);
            return value;
        });
    }, [flush]);
    return {layout, update, ready};
}

const PREFERENCE_KEY = "live_layout";

const SPANS: {value: Span; label: string; title: string}[] = [
    {value: 1, label: "S", title: "Petit : une colonne"},
    {value: 2, label: "M", title: "Moyen : deux colonnes"},
    {value: 3, label: "L", title: "Grand : trois colonnes"},
];

/**
 * « Personnaliser »: the widgets to show, their order and size, and the chat. The columns follow
 * the screen: a size is at most the columns there are room for.
 */
export function LayoutEditor({layout, onChange, columns}: {
    layout: LiveLayout;
    onChange: (next: LiveLayout | ((l: LiveLayout) => LiveLayout)) => void;
    columns: number;
}) {
    const label = (id: WidgetId) => WIDGETS.find(w => w.id === id)!.label;
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button size="sm" variant="ghost" title="Choisir les widgets affichés, leur ordre et leur taille">
                    <LayoutGrid aria-hidden/> Personnaliser
                </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-[22rem] p-0">
                <div className="border-b px-4 py-3">
                    <p className="font-medium">Disposition du suivi</p>
                    <p className="text-xs text-muted-foreground">
                        Pour vous seul·e, sur tous vos appareils. {columns > 1 ? `${columns} colonnes` : "Une colonne"} à cette taille d&apos;écran ;
                        la largeur du chat se règle en glissant son bord.
                    </p>
                </div>
                <ul className="max-h-[60vh] divide-y overflow-y-auto">
                    {layout.order.map((id, i) => {
                        const shown = !layout.hidden.includes(id);
                        return (
                            <li key={id} className="flex items-center gap-2 px-4 py-2">
                                <Switch checked={shown} onCheckedChange={(on) => onChange(l => toggle(l, id, on))}
                                        aria-label={`Afficher « ${label(id)} »`}/>
                                <span className={cn("flex-1 truncate text-sm", !shown && "text-muted-foreground")}>{label(id)}</span>
                                <div role="radiogroup" aria-label={`Taille de « ${label(id)} »`} className="flex rounded-md border p-0.5">
                                    {SPANS.map(s => (
                                        <button key={s.value} type="button" role="radio" aria-checked={layout.spans[id] === s.value}
                                                title={s.title} disabled={!shown}
                                                onClick={() => onChange(l => ({...l, spans: {...l.spans, [id]: s.value}}))}
                                                className={cn("h-6 w-6 rounded text-xs font-medium disabled:opacity-40",
                                                    layout.spans[id] === s.value ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
                                            {s.label}
                                        </button>
                                    ))}
                                </div>
                                <Button size="icon" variant="ghost" className="size-7" disabled={i === 0}
                                        aria-label={`Monter « ${label(id)} »`} onClick={() => onChange(l => move(l, id, -1))}>
                                    <ArrowUp aria-hidden/>
                                </Button>
                                <Button size="icon" variant="ghost" className="size-7" disabled={i === layout.order.length - 1}
                                        aria-label={`Descendre « ${label(id)} »`} onClick={() => onChange(l => move(l, id, 1))}>
                                    <ArrowDown aria-hidden/>
                                </Button>
                            </li>
                        );
                    })}
                    <li className="flex items-center gap-2 px-4 py-2">
                        <Switch checked={!layout.chat.hidden} aria-label="Afficher le Chat Permanence"
                                onCheckedChange={(on) => onChange(l => ({...l, chat: {...l.chat, hidden: !on}}))}/>
                        <span className={cn("flex-1 truncate text-sm", layout.chat.hidden && "text-muted-foreground")}>Chat Permanence</span>
                        {layout.chat.width !== null && (
                            <Button size="sm" variant="ghost" className="h-7 text-xs"
                                    onClick={() => onChange(l => ({...l, chat: {...l.chat, width: null}}))}>
                                Largeur par défaut
                            </Button>
                        )}
                    </li>
                </ul>
                <div className="flex justify-end border-t px-4 py-2">
                    <Button size="sm" variant="ghost" onClick={() => onChange(defaultLayout())}>
                        <RotateCcw aria-hidden/> Réinitialiser
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
}
