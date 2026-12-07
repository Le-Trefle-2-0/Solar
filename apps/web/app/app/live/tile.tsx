"use client";

import {useCallback, useEffect, useLayoutEffect, useRef, useState} from "react";
import {ChevronDown, Minus, MoreHorizontal} from "lucide-react";
import {Button} from "@/components/ui/button";
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem,
    DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {cn} from "@/lib/utils";
import {GAP_PX, ROW_PX, type SizeId, type Tile as TileLayout, tileSpan, widget, type WidgetId} from "@/lib/live-layout";
import {SizePicker} from "./layout-editor";

/** A setting of the widget, in its « ⋯ » menu: one of a few values */
export type TileOption = {key: string; label: string; value: string; choices: {value: string; label: string}[]};

/** How long a press on a widget's title lasts before the board goes into arranging, as on a phone */
const LONG_PRESS_MS = 550;

/** How long the pointer rests on a place before the tiles make room there, as on a phone */
const SETTLE_MS = 160;
/** How long the other tiles take to slide to their new place */
const SLIDE_MS = 200;

/**
 * Moving tiles with the pointer while arranging, as on a phone's home screen: the tile follows the
 * pointer (once a frame, never through React), and when the pointer rests a moment on another tile
 * the dragged one takes its place, the others sliding along (`useSlide`). A tile the whole width
 * wide (the counters' band) goes between rows: before the first tile below the pointer.
 * `onMove(id, before)`: put `id` before `before` (null: last).
 */
export function useTileDrag(onMove: (id: WidgetId, before: WidgetId | null) => void) {
    const [dragging, setDragging] = useState<WidgetId | null>(null);
    // The latest callback, for a drag that started before the board re-rendered
    const moveRef = useRef(onMove);
    useEffect(() => {
        moveRef.current = onMove;
    }, [onMove]);
    const start = useCallback((id: WidgetId, e: React.PointerEvent<HTMLElement>) => {
        if (e.button !== 0) return;
        const el = e.currentTarget;
        const grid = el.parentElement;
        if (!grid) return;
        const rect = el.getBoundingClientRect();
        const grab = {x: e.clientX - rect.left, y: e.clientY - rect.top};
        const origin = {x: e.clientX, y: e.clientY};
        const wide = el.hasAttribute("data-tile-wide");
        let pointer = {x: e.clientX, y: e.clientY};
        let shift = {x: 0, y: 0};
        let moved = false;
        let frame = 0;
        let wanted: WidgetId | null | undefined;
        let wantedSince = 0;
        let applied: WidgetId | null | undefined;
        const pointerId = e.pointerId;

        /** Where the pointer asks the tile to go: before which tile (null: last), undefined: stay */
        const placeAsked = (): WidgetId | null | undefined => {
            const others = [...grid.querySelectorAll<HTMLElement>("[data-tile]")].filter(n => n !== el);
            const order = [...grid.querySelectorAll<HTMLElement>("[data-tile]")].map(n => n.dataset.tile as WidgetId);
            const next = (tile: WidgetId) => order[order.indexOf(tile) + 1] ?? null;
            if (wide) {
                // Between rows: before the first tile whose middle is below the pointer
                const below = others.find(n => {
                    const r = n.getBoundingClientRect();
                    return r.top + r.height / 2 > pointer.y;
                });
                return (below?.dataset.tile as WidgetId | undefined) ?? null;
            }
            const over = others.find(n => {
                const r = n.getBoundingClientRect();
                return pointer.x >= r.left && pointer.x <= r.right && pointer.y >= r.top && pointer.y <= r.bottom;
            });
            if (!over) return undefined;
            const target = over.dataset.tile as WidgetId;
            // Its place: before it when coming from after it, after it when coming from before
            return order.indexOf(id) < order.indexOf(target) ? next(target) : target;
        };

        const tick = () => {
            frame = 0;
            // The tile under the pointer, from its place in the grid (which may have just changed)
            const now = el.getBoundingClientRect();
            const base = {x: now.left - shift.x, y: now.top - shift.y};
            shift = {x: pointer.x - grab.x - base.x, y: pointer.y - grab.y - base.y};
            el.style.transform = `translate3d(${shift.x}px, ${shift.y}px, 0)`;
            const asked = placeAsked();
            const t = performance.now();
            if (asked !== wanted) {
                wanted = asked;
                wantedSince = t;
            }
            if (wanted !== undefined && wanted !== applied && wanted !== id && t - wantedSince >= SETTLE_MS) {
                applied = wanted;
                moveRef.current(id, wanted);
            }
            // Every frame while dragging: the place is taken after a moment of rest, and the tile stays
            // under the pointer when the grid moves around it
            frame = requestAnimationFrame(tick);
        };
        const follow = (ev: PointerEvent) => {
            if (ev.pointerId !== pointerId) return;
            pointer = {x: ev.clientX, y: ev.clientY};
            if (!moved && Math.hypot(ev.clientX - origin.x, ev.clientY - origin.y) < 6) return;
            if (!moved) {
                moved = true;
                setDragging(id);
                document.body.style.userSelect = "none";
            }
            if (!frame) frame = requestAnimationFrame(tick);
        };
        const end = (ev: PointerEvent) => {
            if (ev.pointerId !== pointerId) return;
            if (frame) cancelAnimationFrame(frame);
            frame = 0;
            window.removeEventListener("pointermove", follow);
            window.removeEventListener("pointerup", end);
            window.removeEventListener("pointercancel", end);
            document.body.style.removeProperty("user-select");
            // Back into its place in the grid, smoothly
            el.style.transition = `transform ${SLIDE_MS}ms ease-out`;
            el.style.transform = "translate3d(0, 0, 0)";
            setTimeout(() => {
                el.style.removeProperty("transition");
                el.style.removeProperty("transform");
                setDragging(null);
            }, SLIDE_MS);
        };
        // On the window, not the tile: moving the tile in the page (its new place) loses a pointer capture
        window.addEventListener("pointermove", follow);
        window.addEventListener("pointerup", end);
        window.addEventListener("pointercancel", end);
    }, []);
    return {dragging, start};
}

/**
 * The tiles slide to their new place when the order changes (but the one being dragged, which
 * follows the pointer): each is drawn where it was, then moves to where it is now.
 */
export function useSlide(grid: React.RefObject<HTMLElement | null>, key: string, dragging: WidgetId | null) {
    // Places in the page's layout (offsets: the page's scroll, transforms and animations under way don't count)
    const places = useRef(new Map<string, {left: number; top: number}>());
    useLayoutEffect(() => {
        const el = grid.current;
        if (!el) return;
        const tiles = [...el.querySelectorAll<HTMLElement>("[data-tile]")];
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
            || document.documentElement.dataset.reduceMotion === "on";
        for (const tile of tiles) {
            const id = tile.dataset.tile!;
            const before = places.current.get(id);
            const now = {left: tile.offsetLeft, top: tile.offsetTop};
            places.current.set(id, now);
            if (!before || id === dragging || reduce) continue;
            const dx = before.left - now.left, dy = before.top - now.top;
            if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
            tile.animate([{transform: `translate(${dx}px, ${dy}px)`}, {transform: "translate(0, 0)"}],
                {duration: SLIDE_MS, easing: "cubic-bezier(0.2, 0, 0, 1)"});
        }
    }, [grid, key, dragging]);
}

/**
 * A widget on the board: a tile of the size chosen, its content scrolling inside. Its title folds
 * it to one row (count still shown) and a long press on it starts arranging; « ⋯ » holds its
 * settings. While arranging it trembles, « − » takes it off the board, its sizes show under it,
 * and it can be dragged, or moved with the arrow keys.
 */
export function Tile({tile, columns, title, count, tone, icon: Icon, headerExtra, options = [], editing, dragging, index,
                         onOption, onCollapse, onRemove, onResize, onLongPress, onDragStart, onKeyMove, flash, children}: {
    tile: TileLayout;
    columns: number;
    title: string;
    count?: number;
    tone?: "alert" | "warn" | "good";
    icon: React.ComponentType<{className?: string}>;
    headerExtra?: React.ReactNode;
    options?: TileOption[];
    editing: boolean;
    dragging: boolean;
    index: number;
    onOption: (key: string, value: string) => void;
    onCollapse: (collapsed: boolean) => void;
    onRemove: () => void;
    onResize: (size: SizeId) => void;
    onLongPress: () => void;
    onDragStart: (e: React.PointerEvent<HTMLElement>) => void;
    onKeyMove: (step: -1 | 1) => void;
    flash?: boolean;
    children: React.ReactNode;
}) {
    const def = widget(tile.id);
    const span = tileSpan(tile, columns);
    const press = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pressAt = useRef<{x: number; y: number} | null>(null);
    const longPressed = useRef(false);
    const cancelPress = () => {
        if (press.current) clearTimeout(press.current);
        press.current = null;
    };
    const collapsed = !!tile.collapsed && !editing;
    const band = tile.size === "band" && !collapsed;
    const headingId = `tile-${tile.id}`;

    return (
        <section
            data-tile={tile.id}
            data-tile-wide={span.columns === "all" || span.columns === columns || undefined}
            aria-labelledby={headingId}
            tabIndex={editing ? 0 : undefined}
            onPointerDown={editing ? onDragStart : undefined}
            onKeyDown={editing ? (e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                    e.preventDefault();
                    onKeyMove(-1);
                } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                    e.preventDefault();
                    onKeyMove(1);
                } else if (e.key === "Delete" || e.key === "Backspace") {
                    e.preventDefault();
                    onRemove();
                }
            } : undefined}
            style={{
                gridColumn: span.columns === "all" ? "1 / -1" : `span ${span.columns}`,
                gridRow: `span ${span.rows}`,
                // Folded: one row; otherwise the rows of its size, gaps included. A band unfolded: as high
                // as its content (its row grows, nothing to scroll), a row at least
                ...(band ? {minHeight: ROW_PX} : {height: span.rows * ROW_PX + (span.rows - 1) * GAP_PX}),
            }}
            className={cn("relative min-w-0 outline-none",
                editing && "cursor-grab touch-none focus-visible:ring-2 focus-visible:ring-primary rounded-xl",
                dragging && "z-40 cursor-grabbing will-change-transform")}
        >
            <div className={cn("flex h-full flex-col overflow-hidden rounded-xl border bg-card shadow-xs transition-shadow",
                editing && !dragging && "tile-jiggle",
                dragging && "scale-[1.03] shadow-xl",
                flash && "tile-flash",
                tone === "alert" && !editing && "border-destructive/50",
                tone === "warn" && !editing && "border-amber-500/50")}
                 style={editing ? {"--jiggle-delay": `${(index % 5) * -0.04}s`} as React.CSSProperties : undefined}>
                <header
                    className={cn("flex shrink-0 items-center gap-2 px-4", collapsed ? "h-full" : "h-11 border-b")}
                    onPointerDown={editing ? undefined : (e) => {
                        // The title (which folds the widget on a click) or the header around it; not its other buttons
                        const control = (e.target as HTMLElement).closest("button,a,input,textarea");
                        if (e.button !== 0 || (control && !control.hasAttribute("data-tile-title"))) return;
                        pressAt.current = {x: e.clientX, y: e.clientY};
                        longPressed.current = false;
                        press.current = setTimeout(() => {
                            press.current = null;
                            longPressed.current = true;
                            onLongPress();
                        }, LONG_PRESS_MS);
                    }}
                    onPointerMove={(e) => {
                        if (pressAt.current && Math.hypot(e.clientX - pressAt.current.x, e.clientY - pressAt.current.y) > 8) cancelPress();
                    }}
                    onPointerUp={cancelPress}
                    onPointerLeave={cancelPress}
                >
                    <button type="button" data-tile-title disabled={editing}
                            onClick={() => {
                                // The end of a long press is not a click
                                if (longPressed.current) longPressed.current = false;
                                else onCollapse(!tile.collapsed);
                            }}
                            aria-expanded={!collapsed} title={collapsed ? "Déplier" : "Replier (maintenir pour modifier la disposition)"}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-grab">
                        <Icon className={cn("size-4 shrink-0", tone === "alert" ? "text-destructive" : tone === "warn" ? "text-amber-600" : "text-muted-foreground")}/>
                        <h2 id={headingId} className="truncate text-sm font-semibold">{title}</h2>
                        {count !== undefined && (
                            <span className={cn("rounded-full px-1.5 text-xs font-semibold tabular-nums",
                                tone === "alert" ? "bg-destructive text-white" : tone === "warn" ? "bg-amber-500/20 text-amber-800 dark:text-amber-300"
                                    : tone === "good" ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300" : "bg-muted text-muted-foreground")}>
                                {count}
                            </span>
                        )}
                        {!editing && <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", collapsed && "-rotate-90")} aria-hidden/>}
                    </button>
                    {!editing && !collapsed && headerExtra}
                    {!editing && (
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button size="icon" variant="ghost" className="size-7 shrink-0" aria-label={`Options de « ${title} »`}>
                                    <MoreHorizontal aria-hidden/>
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-60">
                                {options.map(o => (
                                    <div key={o.key}>
                                        <DropdownMenuLabel className="text-xs text-muted-foreground">{o.label}</DropdownMenuLabel>
                                        <DropdownMenuRadioGroup value={o.value} onValueChange={(v) => onOption(o.key, v)}>
                                            {o.choices.map(c => <DropdownMenuRadioItem key={c.value} value={c.value}>{c.label}</DropdownMenuRadioItem>)}
                                        </DropdownMenuRadioGroup>
                                        <DropdownMenuSeparator/>
                                    </div>
                                ))}
                                <DropdownMenuItem onSelect={() => onCollapse(!tile.collapsed)}>{tile.collapsed ? "Déplier" : "Replier"}</DropdownMenuItem>
                                <DropdownMenuItem onSelect={onLongPress}>Modifier la disposition</DropdownMenuItem>
                                <DropdownMenuItem onSelect={onRemove} className="text-destructive focus:text-destructive">Retirer du tableau</DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
                </header>
                {!collapsed && (
                    // While arranging, the content is a picture: nothing in it can be clicked
                    <div className={cn("min-h-0 flex-1 overflow-y-auto", editing && "pointer-events-none select-none")}
                         inert={editing || undefined}>
                        {children}
                    </div>
                )}
            </div>

            {editing && (
                <>
                    <button type="button" onClick={onRemove} onPointerDown={(e) => e.stopPropagation()}
                            aria-label={`Retirer « ${title} » du tableau`} title="Retirer du tableau"
                            className="absolute -left-2 -top-2 z-10 flex size-6 items-center justify-center rounded-full border bg-background text-foreground shadow-md hover:bg-destructive hover:text-white">
                        <Minus className="size-4" aria-hidden/>
                    </button>
                    {def.sizes.length > 1 && (
                        // A band: in its title's line (under it, it would cover what it shows)
                        <div className={cn("absolute z-10 flex px-2", band ? "right-1 top-1.5 justify-end" : "inset-x-0 bottom-2 justify-center")}>
                            <SizePicker sizes={def.sizes} value={tile.size} label={title} onChange={onResize}/>
                        </div>
                    )}
                </>
            )}
        </section>
    );
}
