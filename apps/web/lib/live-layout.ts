/**
 * The layout of « Suivi de permanence », arranged by each referent for themself like the home
 * screen of a phone or a tablet (saved on their account, never shared): the widgets on the board,
 * in their order, each in one of the sizes it comes in, folded or not, with its own options; the
 * others wait in the gallery. Beside them, the Chat Permanence, shown or not, as wide as set.
 *
 * Widgets are tiles of a grid: as many columns as the room allows (one per MIN_COLUMN_PX, up to
 * MAX_COLUMNS), rows of ROW_PX. A size is so many columns by so many rows; the grid packs the
 * tiles so no hole is left, and a tile's content scrolls inside it.
 *
 * One layout per kind of screen (a laptop is not a 4K monitor): « petit » (1–2 columns),
 * « moyen » (3–4), « grand » (5–6). A kind never arranged starts from the nearest one arranged.
 */

export const SIZES = {
    s: {w: 1, h: 2, label: "Petit"},
    m: {w: 2, h: 2, label: "Moyen"},
    t: {w: 1, h: 4, label: "Haut"},
    l: {w: 2, h: 4, label: "Grand"},
    xl: {w: 3, h: 4, label: "Très grand"},
    /** The whole width, one row */
    band: {w: 0, h: 1, label: "Bandeau"},
    /** The whole width, as high as a large one */
    full: {w: 0, h: 4, label: "Toute la largeur"},
} as const;
export type SizeId = keyof typeof SIZES;

export type WidgetDef = {
    id: string;
    label: string;
    description: string;
    sizes: readonly SizeId[];
    size: SizeId;
    /** On the board until removed (else in the gallery until added) */
    shown: boolean;
};

export const WIDGETS = [
    {id: "stats", label: "Compteurs", description: "En attente, libres, en écoute, à surveiller : un clic mène au widget.", sizes: ["band", "m", "s"], size: "band", shown: true},
    {id: "alerts", label: "Alertes", description: "Seulement ce qui demande d'agir : attente longue, sans réponse, appel long, demande de soutien.", sizes: ["s", "m", "t", "l"], size: "m", shown: true},
    {id: "waiting", label: "À attribuer", description: "Les personnes qui attendent un·e bénévole, et qui peut les prendre.", sizes: ["m", "l", "xl", "t"], size: "l", shown: true},
    {id: "listening", label: "En écoute", description: "Chaque bénévole en écoute, ce qui demande un regard d'abord.", sizes: ["m", "l", "xl"], size: "l", shown: true},
    {id: "free", label: "Libres", description: "Les bénévoles présents sans écoute. Glissez une écoute sur un nom pour la lui attribuer.", sizes: ["s", "t", "m"], size: "s", shown: true},
    {id: "transmissions", label: "Transmissions à rédiger", description: "Les écoutes terminées qui attendent leur transmission.", sizes: ["s", "t", "m"], size: "t", shown: true},
    {id: "expected", label: "Attendus", description: "Inscrits, pas encore arrivés.", sizes: ["s", "t"], size: "s", shown: true},
    {id: "schedule", label: "Planning de la soirée", description: "Qui vient quand, d'après les créneaux du planning : là, attendu, parti.", sizes: ["s", "t", "m", "l"], size: "t", shown: false},
    {id: "timeline", label: "Chronologie", description: "Arrivées, écoutes ouvertes, prises en charge, terminées, transmissions.", sizes: ["t", "m", "l"], size: "t", shown: false},
    {id: "watch", label: "Écoutes en parallèle", description: "Plusieurs écoutes en cours côte à côte, une colonne chacune, leur conversation en direct : pour en superviser 3 ou 4 à la fois, et les attribuer ou réattribuer.", sizes: ["l", "xl", "full"], size: "full", shown: false},
    {id: "notes", label: "Notes", description: "Un bloc-notes pour vous seul·e, le temps de la permanence.", sizes: ["s", "m", "t"], size: "m", shown: false},
    {id: "clock", label: "Horloge", description: "L'heure, le temps écoulé et restant de la permanence, la fermeture des nouvelles écoutes.", sizes: ["s", "m", "band"], size: "s", shown: false},
    {id: "evening", label: "Bilan de la soirée", description: "Écoutes ouvertes, prises en charge, terminées, transmises, attente moyenne et la plus longue.", sizes: ["s", "m", "t"], size: "m", shown: false},
    {id: "team", label: "Équipe", description: "Toute l'équipe présente : référent·es, en écoute (laquelle), libres.", sizes: ["s", "t", "m", "l"], size: "t", shown: false},
    {id: "resources", label: "Numéros utiles", description: "Les numéros vers lesquels orienter une personne : urgences, prévention du suicide, écoute.", sizes: ["s", "t", "m"], size: "t", shown: false},
    {id: "today", label: "Aujourd'hui", description: "Les écoutes du jour et leur durée totale (statistiques).", sizes: ["s", "m"], size: "s", shown: true},
] as const satisfies readonly WidgetDef[];

export type WidgetId = typeof WIDGETS[number]["id"];

/** Each widget's own settings: their values, the first being the default */
export const OPTIONS = {
    waiting: {messages: ["shown", "hidden"]},
    listening: {sort: ["signal", "duration", "name"], previews: ["shown", "hidden"]},
    transmissions: {sort: ["oldest", "newest"]},
    timeline: {show: ["all", "ecoutes", "team"]},
    team: {sort: ["state", "name"]},
    watch: {columns: ["auto", "2", "3", "4"], show: ["started", "all"]},
} as const satisfies Partial<Record<WidgetId, Record<string, readonly string[]>>>;
type Options = typeof OPTIONS;
export type OptionOf<W extends keyof Options, K extends keyof Options[W]> = Options[W][K] extends readonly (infer V)[] ? V : never;

export type Tile = {id: WidgetId; size: SizeId; collapsed?: boolean; options?: Record<string, string>};
export type ScreenLayout = {
    /** On the board, in order; the others are in the gallery */
    tiles: Tile[];
    chat: {hidden: boolean; /** px; null: the default */ width: number | null};
};
export const SCREENS = ["compact", "standard", "wide"] as const;
export type Screen = typeof SCREENS[number];
export const SCREEN_LABELS: Record<Screen, string> = {compact: "petit écran", standard: "écran moyen", wide: "grand écran"};
export type LiveLayout = {v: 2; screens: Partial<Record<Screen, ScreenLayout>>};

export const MIN_COLUMN_PX = 340;
export const MAX_COLUMNS = 6;
export const ROW_PX = 88;
export const GAP_PX = 16;
export const CHAT_DEFAULT_PX = 416;
export const CHAT_MIN_PX = 300;
/** The board keeps at least this much room beside the chat */
export const BOARD_MIN_PX = 360;

const ids = WIDGETS.map(w => w.id) as WidgetId[];
export const widget = (id: WidgetId): WidgetDef => WIDGETS.find(w => w.id === id)!;
const isWidget = (v: unknown): v is WidgetId => typeof v === "string" && (ids as string[]).includes(v);
const isSize = (v: unknown): v is SizeId => typeof v === "string" && Object.hasOwn(SIZES, v);

export function defaultScreen(): ScreenLayout {
    return {
        tiles: WIDGETS.filter(w => w.shown).map(w => ({id: w.id, size: w.size})),
        chat: {hidden: false, width: null},
    };
}

export const emptyLayout = (): LiveLayout => ({v: 2, screens: {}});

/** The kind of screen for so many columns. */
export const screenFor = (columns: number): Screen => (columns <= 2 ? "compact" : columns <= 4 ? "standard" : "wide");

/** The layout for this kind of screen: its own, else the nearest one arranged, else the default. */
export function screenLayout(layout: LiveLayout, screen: Screen): ScreenLayout {
    const i = SCREENS.indexOf(screen);
    const near = [...SCREENS].sort((a, b) => Math.abs(SCREENS.indexOf(a) - i) - Math.abs(SCREENS.indexOf(b) - i) || SCREENS.indexOf(b) - SCREENS.indexOf(a));
    for (const s of near) if (layout.screens[s]) return layout.screens[s]!;
    return defaultScreen();
}

export const withScreen = (layout: LiveLayout, screen: Screen, next: ScreenLayout): LiveLayout =>
    ({v: 2, screens: {...layout.screens, [screen]: next}});

function parseTile(raw: unknown): Tile | null {
    if (!raw || typeof raw !== "object") return null;
    const t = raw as Record<string, unknown>;
    if (!isWidget(t.id)) return null;
    const def = widget(t.id);
    const tile: Tile = {id: t.id, size: isSize(t.size) && def.sizes.includes(t.size) ? t.size : def.size};
    if (t.collapsed === true) tile.collapsed = true;
    const allowed = (OPTIONS as Record<string, Record<string, readonly string[]>>)[t.id];
    if (allowed && t.options && typeof t.options === "object") {
        const options: Record<string, string> = {};
        for (const [k, v] of Object.entries(t.options as Record<string, unknown>)) {
            if (allowed[k]?.includes(v as string)) options[k] = v as string;
        }
        if (Object.keys(options).length) tile.options = options;
    }
    return tile;
}

function parseChat(raw: unknown): ScreenLayout["chat"] {
    const chat = {hidden: false, width: null as number | null};
    if (raw && typeof raw === "object") {
        const c = raw as {hidden?: unknown; width?: unknown};
        chat.hidden = c.hidden === true;
        if (typeof c.width === "number" && Number.isFinite(c.width)) chat.width = Math.round(c.width);
    }
    return chat;
}

function parseScreen(raw: unknown): ScreenLayout | null {
    if (!raw || typeof raw !== "object" || !Array.isArray((raw as {tiles?: unknown}).tiles)) return null;
    const seen = new Set<WidgetId>();
    const tiles: Tile[] = [];
    for (const t of (raw as {tiles: unknown[]}).tiles) {
        const tile = parseTile(t);
        if (tile && !seen.has(tile.id)) {
            seen.add(tile.id);
            tiles.push(tile);
        }
    }
    return {tiles, chat: parseChat((raw as {chat?: unknown}).chat)};
}

/** The first layout (one for every screen: order, hidden, a width of 1 to 3 columns), as tiles. */
function fromFirstLayout(raw: Record<string, unknown>): ScreenLayout {
    const order = Array.isArray(raw.order) ? [...new Set(raw.order.filter(isWidget))] : [];
    const hidden = Array.isArray(raw.hidden) ? raw.hidden.filter(isWidget) : [];
    const spans = (raw.spans && typeof raw.spans === "object" ? raw.spans : {}) as Record<string, unknown>;
    const before = ["waiting", "listening", "free", "transmissions", "expected", "today"] as WidgetId[];
    const tiles: Tile[] = [{id: "stats", size: "band"}];
    for (const id of [...order, ...before.filter(id => !order.includes(id))]) {
        if (hidden.includes(id) || !before.includes(id)) continue;
        const def = widget(id);
        const span = spans[id];
        const size: SizeId = span === 3 && def.sizes.includes("xl" as never) ? "xl"
            : span === 2 && def.sizes.includes("l" as never) ? "l"
                : span === 2 && def.sizes.includes("m" as never) ? "m" : def.size;
        tiles.push({id, size});
    }
    return {tiles, chat: parseChat(raw.chat)};
}

/** A stored layout, anything unknown or broken dropped. */
export function parseLayout(value: string | null | undefined): LiveLayout {
    const layout = emptyLayout();
    if (!value) return layout;
    let raw: Record<string, unknown>;
    try {
        raw = JSON.parse(value);
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return layout;
    } catch {
        return layout;
    }
    if (raw.v !== 2) {
        // Saved before the home-screen layout: kept, for the screens never arranged since
        if (Array.isArray(raw.order) || raw.spans || raw.chat) layout.screens.standard = fromFirstLayout(raw);
        return layout;
    }
    const screens = (raw.screens && typeof raw.screens === "object" ? raw.screens : {}) as Record<string, unknown>;
    for (const s of SCREENS) {
        const screen = parseScreen(screens[s]);
        if (screen) layout.screens[s] = screen;
    }
    return layout;
}

/** How many columns the board's widgets get in `width` px. */
export const columnsFor = (width: number) => Math.max(1, Math.min(MAX_COLUMNS, Math.floor(width / MIN_COLUMN_PX)));

/** A tile's place on a grid of `columns`: columns and rows it takes (a folded tile, one row). */
export function tileSpan(tile: Tile, columns: number): {columns: number | "all"; rows: number} {
    const size = SIZES[tile.size];
    return {
        columns: size.w === 0 ? "all" : Math.min(size.w, columns),
        rows: tile.collapsed ? 1 : size.h,
    };
}

/** The chat's width within a row of `total` px: never narrower than its minimum, nor leaving the board too little. */
export function chatWidthIn(width: number | null, total: number): number {
    const max = Math.max(CHAT_MIN_PX, total - BOARD_MIN_PX);
    return Math.max(CHAT_MIN_PX, Math.min(max, width ?? CHAT_DEFAULT_PX));
}

/** Puts `id` where `target` is (dragged onto it), the others moving along. */
export function moveTo(screen: ScreenLayout, id: WidgetId, target: WidgetId): ScreenLayout {
    const from = screen.tiles.findIndex(t => t.id === id);
    const to = screen.tiles.findIndex(t => t.id === target);
    if (from < 0 || to < 0 || from === to) return screen;
    const tiles = [...screen.tiles];
    const [tile] = tiles.splice(from, 1);
    tiles.splice(to, 0, tile);
    return {...screen, tiles};
}

/** Puts `id` just before `before` (null: last); the same layout when it is there already. */
export function moveBefore(screen: ScreenLayout, id: WidgetId, before: WidgetId | null): ScreenLayout {
    const from = screen.tiles.findIndex(t => t.id === id);
    if (from < 0 || before === id) return screen;
    const tiles = screen.tiles.filter(t => t.id !== id);
    const to = before === null ? tiles.length : tiles.findIndex(t => t.id === before);
    if (to < 0 || to === from) return screen;
    tiles.splice(to, 0, screen.tiles[from]);
    return {...screen, tiles};
}

/** Moves a tile one place back (-1) or forward (+1). */
export function moveBy(screen: ScreenLayout, id: WidgetId, step: -1 | 1): ScreenLayout {
    const i = screen.tiles.findIndex(t => t.id === id);
    const j = i + step;
    if (i < 0 || j < 0 || j >= screen.tiles.length) return screen;
    return moveTo(screen, id, screen.tiles[j].id);
}

export const removeTile = (screen: ScreenLayout, id: WidgetId): ScreenLayout =>
    ({...screen, tiles: screen.tiles.filter(t => t.id !== id)});

/** Adds a widget from the gallery, first on the board (as a phone does). */
export function addTile(screen: ScreenLayout, id: WidgetId, size?: SizeId): ScreenLayout {
    if (screen.tiles.some(t => t.id === id)) return screen;
    const def = widget(id);
    return {...screen, tiles: [{id, size: size && def.sizes.includes(size) ? size : def.size}, ...screen.tiles]};
}

export function updateTile(screen: ScreenLayout, id: WidgetId, change: Partial<Omit<Tile, "id">>): ScreenLayout {
    return {...screen, tiles: screen.tiles.map(t => (t.id === id ? {...t, ...change} : t))};
}

/** A widget's option, its default when not set. */
export function optionOf<W extends keyof Options, K extends keyof Options[W] & string>(screen: ScreenLayout, id: W, key: K): OptionOf<W, K> {
    const tile = screen.tiles.find(t => t.id === id);
    const values = (OPTIONS[id] as Record<string, readonly string[]>)[key];
    const value = tile?.options?.[key];
    return (value && values.includes(value) ? value : values[0]) as OptionOf<W, K>;
}

/** A ready-made board, to start from (then arranged as wished): its widgets, the chat as it was. */
export type Preset = {id: string; label: string; description: string; /** Where it fits best */ screens: readonly Screen[]; tiles: readonly Tile[]};

export const PRESETS = [
    {
        id: "default", label: "Équilibré", screens: ["standard"],
        description: "La disposition de départ : un peu de tout, l'attribution en premier.",
        tiles: defaultScreen().tiles,
    },
    {
        id: "essential", label: "L'essentiel", screens: ["compact"],
        description: "Pour un portable ou une fenêtre étroite : ce qui demande d'agir, rien d'autre.",
        tiles: [{id: "stats", size: "band"}, {id: "alerts", size: "m"}, {id: "waiting", size: "m"}, {id: "listening", size: "m"}, {id: "free", size: "s"}, {id: "transmissions", size: "s"}],
    },
    {
        id: "busy", label: "Soirée chargée", screens: ["standard", "wide"],
        description: "Beaucoup d'attente : les personnes à attribuer en grand, qui est libre et qui arrive juste à côté.",
        tiles: [{id: "stats", size: "band"}, {id: "waiting", size: "xl"}, {id: "free", size: "t"}, {id: "alerts", size: "m"}, {id: "expected", size: "s"}, {id: "clock", size: "s"}, {id: "listening", size: "l"}, {id: "transmissions", size: "t"}],
    },
    {
        id: "supervision", label: "Supervision", screens: ["standard", "wide"],
        description: "Suivre les écoutes en cours de près : leurs conversations côte à côte, ce qui demande un regard, la chronologie.",
        tiles: [{id: "stats", size: "band"}, {id: "watch", size: "full"}, {id: "listening", size: "xl"}, {id: "alerts", size: "t"}, {id: "waiting", size: "m"}, {id: "free", size: "s"}, {id: "transmissions", size: "s"}, {id: "timeline", size: "l"}, {id: "team", size: "t"}],
    },
    {
        id: "wall", label: "Grand écran", screens: ["wide"],
        description: "Pour un écran large ou un second écran : tout d'un coup d'œil, l'horloge et le bilan compris.",
        tiles: [
            {id: "stats", size: "band"}, {id: "clock", size: "s"}, {id: "alerts", size: "t"}, {id: "waiting", size: "l"}, {id: "free", size: "t"}, {id: "evening", size: "s"},
            {id: "listening", size: "xl"}, {id: "team", size: "t"}, {id: "transmissions", size: "t"}, {id: "expected", size: "s"}, {id: "today", size: "s"},
            {id: "timeline", size: "l"}, {id: "schedule", size: "t"}, {id: "notes", size: "m"}, {id: "resources", size: "t"},
        ],
    },
    {
        id: "calm", label: "Soirée calme", screens: ["compact", "standard", "wide"],
        description: "Peu d'écoutes : l'heure, le bilan, l'équipe, vos notes, et les écoutes quand elles arrivent.",
        tiles: [{id: "clock", size: "m"}, {id: "waiting", size: "m"}, {id: "evening", size: "m"}, {id: "listening", size: "l"}, {id: "team", size: "t"}, {id: "notes", size: "m"}, {id: "resources", size: "t"}],
    },
] as const satisfies readonly Preset[];
export type PresetId = typeof PRESETS[number]["id"];

/** A preset in place of the board's widgets (the chat stays as it was). */
export const applyPreset = (screen: ScreenLayout, id: PresetId): ScreenLayout =>
    ({...screen, tiles: PRESETS.find(p => p.id === id)!.tiles.map(t => ({...t}))});

/** The preset the board is (same widgets, order and sizes), if any. */
export function presetOf(screen: ScreenLayout): PresetId | null {
    const key = (tiles: readonly Tile[]) => tiles.map(t => `${t.id}:${t.size}`).join(",");
    return PRESETS.find(p => key(p.tiles) === key(screen.tiles))?.id ?? null;
}
