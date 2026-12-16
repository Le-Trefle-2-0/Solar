"use client";

import {type PointerEvent as ReactPointerEvent, useEffect, useId, useRef, useState} from "react";

/**
 * Reordering a list by dragging an item by its handle, with any pointer: mouse, pen or finger.
 * The browser's own drag and drop is not used: it does not start from a button in every browser,
 * never with a finger, and the item it shows under the pointer is only a picture of it.
 *
 * Each item spreads `item(key)`, its handle `handle(key)` (with `touch-none select-none`, so a
 * finger drags instead of scrolling). While the pointer is over another item of the same list,
 * `onOver` moves the dragged one there and gives its key afterwards (the same one for ids, the
 * target's for indexes), or null when it may not go there. `onEnd` follows, told whether the order
 * changed. The pointer is followed on the whole window: moving the item in the page would release a
 * capture on its handle.
 */
export function usePointerReorder({onOver, onEnd}: {
    onOver: (dragged: string, target: string) => string | null;
    onEnd: (moved: boolean) => void;
}) {
    const group = useId();
    const [dragged, setDragged] = useState<string | null>(null);
    const moved = useRef(false);
    const latest = useRef({onOver, onEnd, dragged, settled: true});
    /** Where the pointer last was during a drag */
    const point = useRef<{x: number; y: number} | null>(null);
    /** Released before the last move was drawn: the drag ends once it is, with the order it shows */
    const ending = useRef(false);

    const finish = () => {
        ending.current = false;
        latest.current.onEnd(moved.current);
        setDragged(null);
    };

    /** The item under the pointer, if another of this list, takes the dragged one's place. */
    const follow = () => {
        const current = latest.current;
        if (current.dragged === null || !current.settled || !point.current) return;
        const target = document.elementFromPoint(point.current.x, point.current.y)
            ?.closest<HTMLElement>(`[data-reorder-group="${CSS.escape(group)}"]`)?.dataset.reorderKey;
        if (target === undefined || target === current.dragged) return;
        const next = current.onOver(current.dragged, target);
        if (next === null) return;
        moved.current = true;
        current.dragged = next;
        current.settled = false;
        setDragged(next);
    };

    // Each move waits for the list to be drawn again, so the next one starts from where it is; then
    // the pointer, which may have gone on meanwhile, is followed from there
    useEffect(() => {
        const wasSettled = latest.current.settled;
        latest.current = {onOver, onEnd, dragged, settled: true};
        if (wasSettled) return;
        if (ending.current) finish();
        else follow();
    });

    const followRef = useRef(follow);
    const finishRef = useRef(finish);
    useEffect(() => {
        followRef.current = follow;
        finishRef.current = finish;
    });

    const dragging = dragged !== null;
    useEffect(() => {
        if (!dragging) return;
        const move = (e: PointerEvent) => {
            point.current = {x: e.clientX, y: e.clientY};
            followRef.current();
        };
        const end = () => {
            point.current = null;
            if (latest.current.settled) finishRef.current();
            else ending.current = true;
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", end);
        window.addEventListener("pointercancel", end);
        return () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", end);
            window.removeEventListener("pointercancel", end);
        };
    }, [dragging, group]);

    return {
        /** The key of the item being dragged, if any */
        dragged,
        item: (key: string) => ({"data-reorder-group": group, "data-reorder-key": key}),
        handle: (key: string) => ({
            onPointerDown: (e: ReactPointerEvent) => {
                if (e.button !== 0) return;
                e.preventDefault();
                moved.current = false;
                ending.current = false;
                latest.current.dragged = key;
                setDragged(key);
            },
        }),
    };
}
