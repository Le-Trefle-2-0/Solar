/**
 * The layout of « Suivi de permanence », chosen by each referent for themself (saved on their
 * account, never shared): which widgets show, in what order, how wide, and the width of the Chat
 * Permanence beside them. It fits any screen (a laptop in 1080p, a 21:9 monitor in 4K): the
 * board's widgets sit in as many columns as the room left allows (one per MIN_COLUMN_PX); a widget
 * spans 1 to 3 of them, never more than there are.
 */

export const WIDGETS = [
    {id: "waiting", label: "À attribuer", span: 2},
    {id: "listening", label: "En écoute", span: 2},
    {id: "free", label: "Libres", span: 1},
    {id: "transmissions", label: "Transmissions à rédiger", span: 1},
    {id: "expected", label: "Attendus", span: 1},
    {id: "today", label: "Aujourd'hui", span: 1},
] as const;

export type WidgetId = typeof WIDGETS[number]["id"];
export type Span = 1 | 2 | 3;

export type LiveLayout = {
    /** Every widget, in the order shown */
    order: WidgetId[];
    hidden: WidgetId[];
    spans: Record<WidgetId, Span>;
    chat: {hidden: boolean; /** px; null: the default */ width: number | null};
};

export const MIN_COLUMN_PX = 340;
export const MAX_COLUMNS = 6;
export const CHAT_DEFAULT_PX = 416;
export const CHAT_MIN_PX = 300;
/** The board keeps at least this much room beside the chat */
export const BOARD_MIN_PX = 360;

const ids = WIDGETS.map(w => w.id) as WidgetId[];
const isWidget = (v: unknown): v is WidgetId => typeof v === "string" && (ids as string[]).includes(v);
const isSpan = (v: unknown): v is Span => v === 1 || v === 2 || v === 3;

export function defaultLayout(): LiveLayout {
    return {
        order: [...ids],
        hidden: [],
        spans: Object.fromEntries(WIDGETS.map(w => [w.id, w.span])) as Record<WidgetId, Span>,
        chat: {hidden: false, width: null},
    };
}

/** A stored layout, anything unknown or broken dropped; widgets added since then come last. */
export function parseLayout(value: string | null | undefined): LiveLayout {
    const layout = defaultLayout();
    if (!value) return layout;
    let raw: Record<string, unknown>;
    try {
        raw = JSON.parse(value);
        if (!raw || typeof raw !== "object") return layout;
    } catch {
        return layout;
    }
    if (Array.isArray(raw.order)) {
        const known = [...new Set(raw.order.filter(isWidget))];
        layout.order = [...known, ...ids.filter(id => !known.includes(id))];
    }
    if (Array.isArray(raw.hidden)) layout.hidden = [...new Set(raw.hidden.filter(isWidget))];
    if (raw.spans && typeof raw.spans === "object") {
        for (const [id, span] of Object.entries(raw.spans as Record<string, unknown>)) {
            if (isWidget(id) && isSpan(span)) layout.spans[id] = span;
        }
    }
    const chat = raw.chat as {hidden?: unknown; width?: unknown} | undefined;
    if (chat && typeof chat === "object") {
        layout.chat.hidden = chat.hidden === true;
        if (typeof chat.width === "number" && Number.isFinite(chat.width)) layout.chat.width = Math.round(chat.width);
    }
    return layout;
}

/** How many columns the board's widgets get in `width` px. */
export const columnsFor = (width: number) => Math.max(1, Math.min(MAX_COLUMNS, Math.floor(width / MIN_COLUMN_PX)));

/** A widget's span within `columns`. */
export const spanIn = (span: Span, columns: number) => Math.min(span, columns);

/** The chat's width within a row of `total` px: never narrower than its minimum, nor leaving the board too little. */
export function chatWidthIn(width: number | null, total: number): number {
    const max = Math.max(CHAT_MIN_PX, total - BOARD_MIN_PX);
    return Math.max(CHAT_MIN_PX, Math.min(max, width ?? CHAT_DEFAULT_PX));
}

/** Moves a widget one place up (-1) or down (+1). */
export function move(layout: LiveLayout, id: WidgetId, step: -1 | 1): LiveLayout {
    const order = [...layout.order];
    const i = order.indexOf(id);
    const j = i + step;
    if (i < 0 || j < 0 || j >= order.length) return layout;
    [order[i], order[j]] = [order[j], order[i]];
    return {...layout, order};
}

export function toggle(layout: LiveLayout, id: WidgetId, shown: boolean): LiveLayout {
    const hidden = layout.hidden.filter(h => h !== id);
    return {...layout, hidden: shown ? hidden : [...hidden, id]};
}
