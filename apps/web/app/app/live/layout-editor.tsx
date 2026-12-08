"use client";

import {useCallback, useEffect, useRef, useState} from "react";
import {toast} from "sonner";
import {Check, LayoutTemplate, MessagesSquare, Plus, RotateCcw} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {cn} from "@/lib/utils";
import {apiFetch} from "@/lib/api";
import {
    emptyLayout, type LiveLayout, parseLayout, PRESETS, type PresetId, SCREEN_LABELS, type Screen, SIZES, type SizeId, tileSpan, widget,
    WIDGETS, type WidgetId,
} from "@/lib/live-layout";

const PREFERENCE_KEY = "live_layout";

/**
 * The board's layout of the member signed in: theirs only (never anyone else's), read from their
 * account so it is the same on each device, saved a moment after each change. `ready`: read (the
 * board waits for it, so a hidden chat never shows for an instant).
 */
export function useLiveLayout() {
    const [layout, setLayout] = useState<LiveLayout>(emptyLayout);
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
            .catch((e: Error) => toast.error(e.message === "too_large"
                ? "La disposition est trop grande pour être enregistrée"
                : "La disposition n'a pas pu être enregistrée"));
    }, []);
    useEffect(() => flush, [flush]);
    const update = useCallback((next: (l: LiveLayout) => LiveLayout) => {
        setLayout(current => {
            const value = next(current);
            pending.current = value;
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(flush, 600);
            return value;
        });
    }, [flush]);
    return {layout, update, ready};
}

/** A size drawn as the tile it makes: columns by rows, as on a phone's widget gallery. */
export function SizeGlyph({size, className}: {size: SizeId; className?: string}) {
    const {w, h} = SIZES[size];
    const cols = w === 0 ? 4 : w;
    return (
        <span aria-hidden className={cn("inline-grid gap-px", className)}
              style={{gridTemplateColumns: `repeat(${cols}, 5px)`, gridTemplateRows: `repeat(${Math.max(1, h / 2)}, 5px)`}}>
            <span className="rounded-[2px] bg-current" style={{gridColumn: "1 / -1", gridRow: "1 / -1"}}/>
        </span>
    );
}

/** The sizes a widget comes in, as buttons (in the gallery, and on a tile being arranged). */
export function SizePicker({sizes, value, onChange, label}: {
    sizes: readonly SizeId[];
    value: SizeId;
    onChange: (size: SizeId) => void;
    label: string;
}) {
    return (
        <div role="radiogroup" aria-label={`Taille de « ${label} »`} className="inline-flex items-center gap-0.5 rounded-lg border bg-background p-0.5 shadow-sm">
            {sizes.map(size => (
                <button key={size} type="button" role="radio" aria-checked={value === size} title={SIZES[size].label}
                        onClick={(e) => {
                            e.stopPropagation();
                            onChange(size);
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        className={cn("flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium",
                            value === size ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>
                    <SizeGlyph size={size}/> {SIZES[size].label}
                </button>
            ))}
        </div>
    );
}

/** While arranging: what to do, the gallery, back to the default, done. */
export function EditBar({screen, columns, minHeight, demo, onAdd, onPresets, onReset, onDone}: {
    screen: Screen;
    columns: number;
    /** On the fictional permanence (outside a permanence) */
    demo: boolean;
    /** As high as the permanence's bar it replaces */
    minHeight: number;
    onAdd: () => void;
    onPresets: () => void;
    onReset: () => void;
    onDone: () => void;
}) {
    const [confirm, confirmDialog] = useConfirm();
    return (
        <div role="region" aria-label="Modifier la disposition" style={{minHeight}}
             className="bar-swap-next sticky top-2 z-30 flex flex-wrap items-center gap-2 rounded-xl border border-primary/40 bg-background/95 px-3 py-2 shadow-md backdrop-blur">
            {confirmDialog}
            {/* Wide enough to read: the buttons go under it on a narrow board */}
            <div className="min-w-0 flex-1 basis-80">
                <p className="text-sm font-medium">
                    {demo && <span className="mr-1.5 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs text-amber-800 dark:text-amber-300">Permanence fictive</span>}
                    Disposition pour {SCREEN_LABELS[screen]} · {columns > 1 ? `${columns} colonnes` : "une colonne"}
                </p>
                <p className="text-xs text-muted-foreground" title="Ou les flèches du clavier sur un widget sélectionné">
                    {demo ? "Données inventées, pour placer les widgets : seule la disposition est enregistrée. " : ""}
                    Glissez pour déplacer, choisissez la taille, − pour retirer. Pour vous seul·e, sur tous vos appareils.
                </p>
            </div>
            <Button size="sm" variant="outline" onClick={onAdd}><Plus aria-hidden/> Ajouter un widget</Button>
            <Button size="sm" variant="outline" onClick={onPresets}><LayoutTemplate aria-hidden/> Modèles</Button>
            <Button size="sm" variant="ghost" onClick={async () => {
                if (await confirm({
                    title: "Revenir à la disposition par défaut ?",
                    description: `Pour ${SCREEN_LABELS[screen]} : les widgets de départ, à leur taille, et le chat à sa largeur. Les autres écrans gardent la leur.`,
                    action: "Réinitialiser",
                })) onReset();
            }}>
                <RotateCcw aria-hidden/> Réinitialiser
            </Button>
            <Button size="sm" onClick={onDone}><Check aria-hidden/> Terminé</Button>
        </div>
    );
}

/** The widgets not on the board, to add one in the size chosen; the chat when hidden. */
export function WidgetGallery({open, onOpenChange, shown, available, onAdd, chatHidden, onShowChat}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    shown: WidgetId[];
    /** The widgets this member may have (« Aujourd'hui »: the statistics) */
    available: (id: WidgetId) => boolean;
    onAdd: (id: WidgetId, size: SizeId) => void;
    chatHidden: boolean;
    onShowChat: () => void;
}) {
    const [sizes, setSizes] = useState<Partial<Record<WidgetId, SizeId>>>({});
    const missing = WIDGETS.filter(w => !shown.includes(w.id) && available(w.id));
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Ajouter un widget</DialogTitle>
                    <DialogDescription>Il se place en premier ; glissez-le ensuite où vous voulez.</DialogDescription>
                </DialogHeader>
                {missing.length === 0 && !chatHidden ? (
                    <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Tous les widgets sont déjà sur le tableau.</p>
                ) : (
                    <ul className="grid gap-3 sm:grid-cols-2">
                        {chatHidden && (
                            <li className="flex flex-col gap-3 rounded-xl border bg-card p-4">
                                <div className="flex items-start gap-3">
                                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><MessagesSquare className="size-5" aria-hidden/></span>
                                    <div className="min-w-0">
                                        <p className="font-medium">Chat Permanence</p>
                                        <p className="text-sm text-muted-foreground">Le chat de l&apos;équipe, à droite du tableau.</p>
                                    </div>
                                </div>
                                <Button size="sm" className="self-end" onClick={() => {
                                    onShowChat();
                                    onOpenChange(false);
                                }}><Plus aria-hidden/> Ajouter</Button>
                            </li>
                        )}
                        {missing.map(w => {
                            const size = sizes[w.id] ?? w.size;
                            return (
                                <li key={w.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4">
                                    <div className="min-w-0">
                                        <p className="font-medium">{w.label}</p>
                                        <p className="text-sm text-muted-foreground">{w.description}</p>
                                    </div>
                                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
                                        <SizePicker sizes={w.sizes} value={size} label={w.label} onChange={(s) => setSizes(v => ({...v, [w.id]: s}))}/>
                                        <Button size="sm" onClick={() => {
                                            onAdd(w.id, size);
                                            onOpenChange(false);
                                        }}><Plus aria-hidden/> Ajouter</Button>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </DialogContent>
        </Dialog>
    );
}

/** A preset drawn small, as the board would place it on this many columns. */
function PresetPreview({tiles, columns}: {tiles: readonly {id: WidgetId; size: SizeId}[]; columns: number}) {
    return (
        <div aria-hidden className="grid rounded-lg bg-muted/60 p-1.5"
             style={{gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridAutoRows: 9, gap: 3, gridAutoFlow: "row dense"}}>
            {tiles.map(t => {
                const span = tileSpan(t, columns);
                return (
                    <div key={t.id} className="overflow-hidden rounded-[3px] border border-primary/25 bg-background px-1 text-[8px] leading-[9px] text-muted-foreground"
                         style={{gridColumn: span.columns === "all" ? "1 / -1" : `span ${span.columns}`, gridRow: `span ${span.rows}`}}>
                        <span className="line-clamp-2">{widget(t.id).label}</span>
                    </div>
                );
            })}
        </div>
    );
}

/**
 * Ready-made boards to start from, those that suit this screen first, each drawn as it would be
 * here. Choosing one replaces this screen's widgets (the chat stays as it is; the other screens
 * keep theirs); the toast can undo it.
 */
export function PresetPicker({open, onOpenChange, screen, columns, current, available, onApply}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    screen: Screen;
    columns: number;
    current: PresetId | null;
    available: (id: WidgetId) => boolean;
    onApply: (id: PresetId) => void;
}) {
    const fits = (p: typeof PRESETS[number]) => (p.screens as readonly Screen[]).includes(screen);
    const presets = [...PRESETS].sort((a, b) => Number(fits(b)) - Number(fits(a)));
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-4xl">
                <DialogHeader>
                    <DialogTitle>Modèles de disposition</DialogTitle>
                    <DialogDescription>
                        Un point de départ pour {SCREEN_LABELS[screen]} ({columns > 1 ? `${columns} colonnes` : "une colonne"}) : il remplace les widgets de cet écran,
                        à réarranger ensuite comme vous voulez. Le chat et les autres écrans ne changent pas.
                    </DialogDescription>
                </DialogHeader>
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {presets.map(p => {
                        const tiles = p.tiles.filter(t => available(t.id));
                        const isCurrent = current === p.id;
                        return (
                            <li key={p.id}>
                                <button type="button" disabled={isCurrent} onClick={() => {
                                    onApply(p.id);
                                    onOpenChange(false);
                                }}
                                        className={cn("flex h-full w-full flex-col gap-2 rounded-xl border bg-card p-3 text-left transition-colors",
                                            isCurrent ? "border-primary/60" : "hover:border-primary/60 hover:shadow-sm")}>
                                    <PresetPreview tiles={tiles} columns={columns}/>
                                    <span className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-medium">{p.label}</span>
                                        {isCurrent ? <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">Disposition actuelle</span>
                                            : fits(p) && <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-800 dark:text-emerald-300">Conseillé pour cet écran</span>}
                                    </span>
                                    <span className="text-sm text-muted-foreground">{p.description}</span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            </DialogContent>
        </Dialog>
    );
}
