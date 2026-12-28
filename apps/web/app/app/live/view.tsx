"use client";

import {createContext, memo, useCallback, useContext, useEffect, useRef, useState} from "react";
import Link from "next/link";
import {
    AlertTriangle, Archive, BarChart3, ClipboardList, Bell, CalendarClock, ChevronDown, Clock, Columns3, Ear, GripVertical, History, Hourglass, LayoutGrid, LayoutTemplate,
    Headphones, Info, LifeBuoy, ListChecks, LogOut, Maximize2, Megaphone, MessageSquareText, MessagesSquare, Minus, MoreHorizontal, NotebookPen, PauseCircle,
    MessageCircleOff, Phone, PhoneCall, PhoneOff, PlayCircle, Power, ShieldCheck, ShieldOff, StickyNote, Timer, TrendingUp, UserCheck, UserRoundPlus, Users,
} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {DiveLink} from "@/lib/dive";
import {TicketInfoDialogOpen} from "@/components/ticket-info-dialog";
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Skeleton} from "@/components/ui/skeleton";
import {MANAGER_ERRORS, PermanencePresence} from "@/components/permanence-presence";
import {Chat} from "@/components/chat";
import {PermanenceVoiceControls} from "@/components/voice/chat-voice-controls";
import {useFitToScreen} from "@/hooks/use-fit-to-screen";
import {
    addTile, applyPreset, BOARD_MIN_PX, CHAT_MIN_PX, chatWidthIn, columnsFor, defaultScreen, GAP_PX, MIN_COLUMN_PX, moveBefore, moveBy, optionOf,
    PRESETS, presetOf, removeTile, ROW_PX, type ScreenLayout, screenFor, screenLayout, type SizeId, type Tile as TileLayout, updateTile,
    type WidgetId, withScreen,
} from "@/lib/live-layout";
import {EditBar, PresetPicker, useLiveLayout, WidgetGallery} from "./layout-editor";
import {Tile, type TileOption, useSlide, useTileDrag} from "./tile";
import {WatchWidget} from "./watch";
import {ChatSwitcher, type DirectTarget} from "./chat-switcher";
import {useReinforcementChoice} from "./reinforcement-dialog";
import {directPath} from "@/lib/direct-channel";
import {openDirectMessageAction} from "@/app/actions/direct-messages";
import {DEMO_CHAT, demoBoard} from "./demo";
import {
    type Alert, AlertsWidget, ClockWidget, type Counter, Empty, EveningWidget, NotesWidget, ResourcesWidget, ScheduleWidget, span,
    StatsWidget, TeamWidget, TimelineWidget, useEvening, useSupportRequests,
} from "./widgets";
import {SpectatePanel, useSpectate} from "@/components/spectate-panel";
import {LONG_CALL_MS} from "@/components/ticket-timers";
import {useSocket} from "@/context/Socket";
import {useVoice} from "@/context/Voice";
import {apiFetch} from "@/lib/api";
import {cn} from "@/lib/utils";
import {LoadError} from "@/components/ui/load-error";

/**
 * "Suivi de permanence" (#338): the active manager runs the permanence from here. A board of
 * widgets each referent arranges for themself, as the home screen of a phone or a tablet (long
 * press on a widget's title, or « Modifier la disposition »: the widgets tremble, move by dragging,
 * change size, go back to the gallery with « − »; « Ajouter un widget » brings them back):
 * - the counters, each a way to its widget; the alerts, only what calls for the referent now;
 * - who is waiting for a volunteer, for how long, what they wrote, the free volunteers to give the
 *   écoute to in one click (or by dropping it on a name in « Libres »);
 * - each volunteer in an écoute, with what needs a look first;
 * - who is free, the transmissions left to write, who is expected, the evening's schedule and
 *   timeline, the referent's notes, today's figures.
 * Beside it, the permanence's chat, to write to the team without leaving the board.
 * Kept current by the socket (an active manager follows every écoute: new écoutes, messages,
 * closings, assignments), so the board can stay open the whole permanence without refreshing;
 * the durations move every 15 seconds. A manager who is a listener today sees how to take the
 * role, not the écoutes (#334).
 */

export type Present = {
    id: string;
    name: string;
    status: "available" | "in_ticket";
    ticket: { channelId: string; reference: string } | null;
};

export type PresenceState = {
    permanence: { id: string; title: string; channelId: string; start: string; end: string } | null;
    me: { present: boolean; manager?: boolean; canManage?: boolean };
    managers?: { id: string; name: string }[];
    team: { present: Present[]; expected: { id: string; name: string }[] } | null;
    /** The reinforcement calls of this permanence (absent from an older server) */
    reinforcement?: { count: number; lastAt: string | null } | null;
};

/** GET /v1/permanence/board */
export type BoardTicket = {
    id: number;
    reference: string;
    channelId: string;
    statusName: "waiting" | "started" | "closed" | string;
    source: string;
    createdAt: string;
    /** Ended, waiting for its transmission: about since when (absent from an older server) */
    endedAt?: string | null;
    callStartedAt: string | null;
    volunteer: { id: string; name: string } | null;
    lastMessages: { id: number; at: string; author: "person" | "team" | "note"; name: string | null; content: string }[];
};

export type Today = { volume: number; totalDuration: number };

/** GET /v1/permanence/reception: whether the running permanence takes new écoutes, and who may change it */
export type Reception = {
    permanence: { id: string } | null;
    paused: boolean;
    /** When new écoutes stop on their own before the end (absent from an older server), and whether it has come */
    cutoffAt?: string | null;
    cutOff?: boolean;
    canPause: boolean;
    canResume: boolean;
    /** Absent from an older server */
    canClose?: boolean;
    /** The permanence closed early, which may run again until its planned end (absent from an older server) */
    closed?: { id: string; title: string; closedAt: string; plannedEnd: string } | null;
    canReopen?: boolean;
};

const TICK_MS = 15_000;
/** A person waiting this long for a volunteer is shown in red. */
const LONG_WAIT_MS = 10 * 60_000;
/** A written écoute open this long is shown as long. */
const LONG_TICKET_MS = 60 * 60_000;
/** The person wrote last and nobody answered for this long. */
const UNANSWERED_MS = 5 * 60_000;
/** No message at all for this long in a written écoute. */
const QUIET_MS = 15 * 60_000;
/** A transmission still to write this long after the écoute ended */
const LATE_TRANSMISSION_MS = 30 * 60_000;

const time = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit"});
const since = (iso: string, now: number) => now - new Date(iso).getTime();

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

type Tone = "alert" | "warn" | "good" | undefined;
const TONE: Record<Exclude<Tone, undefined>, string> = {
    alert: "border-destructive/50 bg-destructive/10 text-destructive",
    warn: "border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300",
    good: "border-emerald-600/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
};

/** A small timer or signal: "Ouverte 42 min", "Appel 50 min" */
function Chip({icon: Icon, children, tone, title}: { icon: typeof Clock; children: React.ReactNode; tone?: Tone; title?: string }) {
    return (
        <span title={title} className={cn("inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs", tone ? TONE[tone] : "bg-background text-muted-foreground")}>
            <Icon className="size-3.5" aria-hidden/>
            {children}
        </span>
    );
}

function Messages({messages, className}: { messages: BoardTicket["lastMessages"]; className?: string }) {
    if (messages.length === 0) return <p className={cn("text-sm text-muted-foreground", className)}>Aucun message pour l&apos;instant.</p>;
    return (
        <ol className={cn("space-y-1.5 border-l-2 pl-3 text-sm", className)} aria-label="Derniers messages">
            {messages.map(m => (
                <li key={m.id} className={cn("break-words", m.author === "note" && "italic text-muted-foreground")}>
                    <span className={cn("font-medium", m.author === "person" && "text-primary")}>
                        {m.author === "person" ? "Personne écoutée" : m.author === "note" ? "Note de l'équipe" : m.name ?? "Bénévole"}
                    </span>
                    <span className="text-xs text-muted-foreground"> · {time(m.at)}</span>
                    <span className="block text-foreground/90">{m.content}</span>
                </li>
            ))}
        </ol>
    );
}

type Signal = { tone: Tone; text: string; icon: typeof Clock };

/** The one thing that needs the manager's eye on an écoute in progress, the most pressing. */
function signal(ticket: BoardTicket, now: number): Signal | null {
    const last = ticket.lastMessages.at(-1);
    const call = ticket.callStartedAt ? since(ticket.callStartedAt, now) : null;
    if (call !== null) {
        return call >= LONG_CALL_MS ? {tone: call >= 2 * LONG_CALL_MS ? "alert" : "warn", icon: PhoneCall, text: "Appel long"} : null;
    }
    if (last && last.author === "person" && since(last.at, now) >= UNANSWERED_MS) {
        return {tone: "alert", icon: Hourglass, text: `Sans réponse depuis ${span(since(last.at, now))}`};
    }
    if (last && since(last.at, now) >= QUIET_MS) {
        return {tone: "warn", icon: AlertTriangle, text: `Silencieuse depuis ${span(since(last.at, now))}`};
    }
    if (since(ticket.createdAt, now) >= LONG_TICKET_MS) return {tone: "warn", icon: Clock, text: "Écoute longue"};
    return null;
}

const severity = (s: Signal | null) => (s?.tone === "alert" ? 2 : s?.tone === "warn" ? 1 : 0);

/**
 * A free volunteer who may be given an écoute. `until`: they took this person in charge less than
 * 30 days ago and may again from then (the association's rule: a warning, never a lock); null: they
 * may; undefined: not known (dropped from « Libres »), asked when assigning.
 */
type Candidate = { id: string; name: string; until?: string | null };

/** The fictional board's volunteers who may take an écoute (null: a real permanence) */
const DemoCandidates = createContext<Candidate[] | null>(null);
/** The board's confirmation dialog, for the warning before assigning */
const BoardConfirm = createContext<ReturnType<typeof useConfirm>[0] | null>(null);

/**
 * A debrief asked of the volunteer of an écoute, written or by voice: a message in the referent's
 * private conversation with them (notified like any), which then opens in the chat panel; the call
 * is made from there. Null on the fictional board.
 */
type DebriefKind = "written" | "voice";
const BoardDebrief = createContext<((ticket: BoardTicket, kind: DebriefKind) => void) | null>(null);

function debriefText(ticket: Pick<BoardTicket, "reference" | "statusName" | "endedAt">, kind: DebriefKind) {
    const ended = ticket.statusName === "closed" || !!ticket.endedAt;
    const when = ended ? "Dès que tu peux" : "Quand l'écoute sera terminée";
    return kind === "voice"
        ? `🎧 Débrief vocal demandé pour l'écoute n°${ticket.reference}. ${when}, appelle-moi depuis cette conversation et on en parle ensemble.`
        : `📝 Débrief écrit demandé pour l'écoute n°${ticket.reference}. ${when}, écris-moi ici comment elle s'est passée : ce qui t'a marqué, et ce dont tu aurais besoin.`;
}

/** « Demander un débrief » as menu items (in an écoute's menu) */
function DebriefItems({ticket}: { ticket: BoardTicket }) {
    const ask = useContext(BoardDebrief);
    if (!ticket.volunteer) return null;
    return (
        <>
            <DropdownMenuSeparator/>
            <DropdownMenuItem disabled={!ask} onSelect={() => ask?.(ticket, "written")}>
                <NotebookPen aria-hidden/> Demander un débrief écrit
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!ask} onSelect={() => ask?.(ticket, "voice")}>
                <Phone aria-hidden/> Demander un débrief vocal
            </DropdownMenuItem>
        </>
    );
}

/** « Débrief » as a button with its two choices (on a volunteer's row, a transmission to write) */
function DebriefButton({ticket, compact = false}: { ticket: BoardTicket; compact?: boolean }) {
    const ask = useContext(BoardDebrief);
    if (!ticket.volunteer) return null;
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                {compact ? (
                    <Button size="icon" variant="ghost" className="size-7 shrink-0" title={`Demander un débrief à ${ticket.volunteer.name}`}
                            aria-label={`Demander un débrief à ${ticket.volunteer.name} pour l'écoute n°${ticket.reference}`}>
                        <ClipboardList aria-hidden/>
                    </Button>
                ) : <Button size="sm" variant="ghost"><ClipboardList aria-hidden/> Débrief</Button>}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem disabled={!ask} onSelect={() => ask?.(ticket, "written")}>
                    <NotebookPen aria-hidden/> Débrief écrit
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!ask} onSelect={() => ask?.(ticket, "voice")}>
                    <Phone aria-hidden/> Débrief vocal
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/** The free volunteers for this écoute (present, not in an écoute), those already met last. */
function useCandidates(channelId: string, refreshKey: string, enabled = true) {
    const demo = useContext(DemoCandidates);
    const [list, setList] = useState<Candidate[] | null>(null);
    useEffect(() => {
        if (!enabled || demo) return;
        let alive = true;
        apiFetch(`/v1/events/getAvailable?channelID=${encodeURIComponent(channelId)}&withIneligible=1`)
            .then((l: Candidate[]) => alive && setList(Array.isArray(l) ? l.map(v => ({...v, until: v.until ?? null})) : []), () => alive && setList([]));
        return () => {
            alive = false;
        };
    }, [channelId, refreshKey, enabled, demo]);
    return demo ?? list;
}

const dayOf = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", {weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris"});

/** « Déjà écouté·e » : when they may take this person in charge again */
const ineligibleHint = (v: Candidate) => v.until ? `A déjà pris en charge cette personne il y a moins de 30 jours (de nouveau possible le ${dayOf(v.until)})` : undefined;

/**
 * Before giving an écoute to someone who took this person in charge less than 30 days ago: a word
 * to the referent, who decides (true: go on).
 */
async function acceptIneligible(confirm: ReturnType<typeof useConfirm>[0] | null, ticket: BoardTicket, volunteer: Candidate) {
    let until = volunteer.until;
    if (until === undefined) {
        try {
            const res = await apiFetch(`/v1/events/getAvailable?channelID=${encodeURIComponent(ticket.channelId)}&lists=ineligible`);
            until = (res?.ineligible as { id: string; until: string }[] | undefined)?.find(u => u.id === volunteer.id)?.until ?? null;
        } catch {
            until = null;
        }
    }
    if (!until || !confirm) return true;
    return confirm({
        title: `${volunteer.name} a déjà pris en charge cette personne`,
        description: `C'était il y a moins de 30 jours : selon la règle de l'association, ${volunteer.name} ne devrait la reprendre qu'à partir du ${dayOf(until)}. Vous pouvez tout de même lui attribuer l'écoute n°${ticket.reference} si c'est préférable.`,
        action: "Attribuer quand même",
    });
}

async function assignTicket(ticket: BoardTicket, volunteer: Candidate, confirm: ReturnType<typeof useConfirm>[0] | null) {
    if (!await acceptIneligible(confirm, ticket, volunteer)) return false;
    try {
        const res = await apiFetch("/v1/tickets/assign", {method: "POST", body: JSON.stringify({ticketID: ticket.id, assignmentID: volunteer.id})});
        if (!res?.success) throw new Error(res?.error || "refused");
        toast.success(`Écoute n°${ticket.reference} attribuée à ${volunteer.name}`);
        return true;
    } catch (e) {
        const code = (e as Error).message;
        toast.error(code === "busy" ? `${volunteer.name} est déjà en écoute.`
            : code === "not_present" ? `${volunteer.name} n'est pas présent·e à la permanence.`
                : code === "User cannot handle tickets" ? `${volunteer.name} ne peut pas prendre d'écoute avec son rôle.`
                    : "L'écoute n'a pas été attribuée");
        return false;
    }
}

/*
 * Dragging between widgets: an écoute (waiting, or in progress to hand over) dropped on a free
 * volunteer, or a free volunteer dropped on a waiting écoute. The other way to do the same as the
 * buttons, never the only one.
 */
const DRAG_TYPE = "application/x-solar-board";
type DragPayload = { kind: "ticket"; id: number } | { kind: "volunteer"; id: string; name: string };
const dragKindOf = (e: React.DragEvent) => {
    const t = [...e.dataTransfer.types].find(x => x.startsWith(`${DRAG_TYPE}+`));
    return t ? t.slice(DRAG_TYPE.length + 1) as DragPayload["kind"] : null;
};
function startDrag(e: React.DragEvent, payload: DragPayload) {
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(payload));
    // The kind in the type too: readable while dragging over (the data is only on drop)
    e.dataTransfer.setData(`${DRAG_TYPE}+${payload.kind}`, "");
    e.dataTransfer.effectAllowed = "move";
}
function dropped(e: React.DragEvent): DragPayload | null {
    try {
        return JSON.parse(e.dataTransfer.getData(DRAG_TYPE)) as DragPayload;
    } catch {
        return null;
    }
}

/** A drop target of the board: lit up while something it takes is dragged over it. */
function useDropTarget(accepts: DragPayload["kind"], onDrop: (payload: DragPayload) => void) {
    const [over, setOver] = useState(false);
    // Taking it on entering too: a quick drag may be let go before the first « dragover »
    const take = (e: React.DragEvent) => {
        if (dragKindOf(e) !== accepts) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(true);
    };
    return {
        over,
        props: {
            onDragEnter: take,
            onDragOver: take,
            onDragLeave: () => setOver(false),
            onDrop: (e: React.DragEvent) => {
                setOver(false);
                const payload = dropped(e);
                if (!payload || payload.kind !== accepts) return;
                e.preventDefault();
                onDrop(payload);
            },
        },
    };
}

/** A person waiting for a volunteer: how long, what they wrote, and who can take it, in one click. */
function WaitingTicket({ticket, now, refreshKey, onChanged, confirm, showMessages}: {
    ticket: BoardTicket;
    now: number;
    refreshKey: string;
    onChanged: () => void;
    confirm: ReturnType<typeof useConfirm>[0];
    showMessages: boolean;
}) {
    const candidates = useCandidates(ticket.channelId, refreshKey);
    const [busy, setBusy] = useState(false);
    const waited = since(ticket.createdAt, now);
    const assign = async (v: Candidate) => {
        setBusy(true);
        if (await assignTicket(ticket, v, confirm)) onChanged();
        setBusy(false);
    };
    // A free volunteer dropped on it
    const drop = useDropTarget("volunteer", (p) => p.kind === "volunteer" && void assign({id: p.id, name: p.name}));
    const archive = async () => {
        const ok = await confirm({
            title: `Archiver l'écoute n°${ticket.reference} ?`,
            description: "Personne ne l'a prise en charge : elle est fermée et archivée sans transmission, avec votre nom. La personne ne peut plus écrire.",
            action: "Archiver",
        });
        if (!ok) return;
        try {
            const res = await apiFetch("/v1/tickets/close", {method: "POST", body: JSON.stringify({channelID: ticket.channelId, withoutTransmission: true})});
            if (!res?.success) throw new Error(res?.error || "refused");
            toast.success("Écoute archivée");
            onChanged();
        } catch {
            toast.error("L'écoute n'a pas été archivée");
        }
    };

    return (
        <article aria-label={`Écoute n°${ticket.reference} en attente`} draggable data-dive-target={ticket.channelId}
                 onDragStart={(e) => startDrag(e, {kind: "ticket", id: ticket.id})}
                 {...drop.props}
                 title="Glissez-la sur un nom de « Libres » pour l'attribuer"
                 className={cn("rounded-lg border bg-background p-3 transition-shadow",
                     waited >= LONG_WAIT_MS ? "border-destructive/60" : "border-amber-500/50",
                     drop.over && "ring-2 ring-primary ring-offset-2")}>
            <div className="flex flex-wrap items-center gap-2">
                <GripVertical className="size-4 shrink-0 cursor-grab text-muted-foreground/60" aria-hidden/>
                <DiveLink channelId={ticket.channelId} className="font-semibold underline-offset-2 hover:underline">
                    Écoute n°{ticket.reference}
                </DiveLink>
                <span className="text-xs text-muted-foreground">Arrivée à {time(ticket.createdAt)}</span>
                <Chip icon={Hourglass} tone={waited >= LONG_WAIT_MS ? "alert" : "warn"}>Attend depuis <strong className="tabular-nums">{span(waited)}</strong></Chip>
                {ticket.volunteer && <Chip icon={Ear}>Proposée à {ticket.volunteer.name}</Chip>}
            </div>
            {showMessages && <Messages messages={ticket.lastMessages} className="mt-2"/>}
            <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground">Attribuer à :</span>
                {candidates === null
                    ? <Skeleton className="h-8 w-32"/>
                    : candidates.length === 0
                        ? <span className="text-sm text-muted-foreground">personne n&apos;est libre pour cette écoute.</span>
                        : candidates.map(v => (
                            <Button key={v.id} size="sm" disabled={busy} onClick={() => void assign(v)}
                                    variant={v.until ? "outline" : "default"} title={ineligibleHint(v)}
                                    className={cn(v.until && "border-amber-500/60 text-amber-800 dark:text-amber-300")}>
                                {v.until ? <AlertTriangle aria-hidden/> : <UserCheck aria-hidden/>} {v.name}
                                {v.until && <span className="sr-only"> : {ineligibleHint(v)}</span>}
                            </Button>
                        ))}
                <span className="flex-1"/>
                <Button asChild variant="ghost" size="sm">
                    <DiveLink channelId={ticket.channelId}><MessageSquareText aria-hidden/> Ouvrir</DiveLink>
                </Button>
                {!ticket.volunteer && (
                    <Button variant="ghost" size="sm" onClick={() => void archive()}><Archive aria-hidden/> Archiver</Button>
                )}
            </div>
        </article>
    );
}

/** Handing an écoute in progress to someone else: the free volunteers allowed to take it. */
/**
 * Giving an écoute to a free volunteer: « Réattribuer » one in progress, « Attribuer » one waiting
 * (`compact`: an icon, in « Écoutes en parallèle »).
 */
function ReassignButton({ticket, refreshKey, onAssigned, compact = false}: { ticket: BoardTicket; refreshKey: string; onAssigned: () => void; compact?: boolean }) {
    const label = ticket.statusName === "waiting" ? "Attribuer" : "Réattribuer";
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const confirm = useContext(BoardConfirm);
    // Asked only when the list is opened
    const candidates = useCandidates(ticket.channelId, refreshKey, open);
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                {compact ? (
                    <Button size="icon" variant="ghost" className="size-7 shrink-0" title={`${label} l'écoute`}
                            aria-label={`${label} l'écoute n°${ticket.reference}`}>
                        <UserRoundPlus aria-hidden/>
                    </Button>
                ) : <Button size="sm" variant="ghost"><UserRoundPlus aria-hidden/> {label}</Button>}
            </PopoverTrigger>
            <PopoverContent align="end" className="w-64 p-1">
                <p className="px-2 py-1.5 text-xs text-muted-foreground">Bénévoles présents et libres</p>
                {candidates === null
                    ? <Skeleton className="m-2 h-6"/>
                    : candidates.length === 0
                        ? <p className="px-2 py-2 text-sm text-muted-foreground">Personne n&apos;est libre pour cette écoute.</p>
                        : candidates.map(v => (
                            <button key={v.id} type="button" disabled={busy}
                                    onClick={async () => {
                                        setBusy(true);
                                        if (await assignTicket(ticket, v, confirm)) {
                                            setOpen(false);
                                            onAssigned();
                                        }
                                        setBusy(false);
                                    }}
                                    title={ineligibleHint(v)}
                                    className="flex w-full items-start gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent disabled:opacity-50">
                                {v.until
                                    ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden/>
                                    : <UserCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden/>}
                                <span className="min-w-0">
                                    {v.name}
                                    {v.until && (
                                        <span className="block text-xs text-amber-700 dark:text-amber-400">
                                            Déjà écouté·e il y a moins de 30 jours · possible le {dayOf(v.until)}
                                        </span>
                                    )}
                                </span>
                            </button>
                        ))}
            </PopoverContent>
        </Popover>
    );
}

/**
 * The rest of what a referent may do with an écoute, in « Écoutes en parallèle »'s columns: its
 * information (vigilances, ineligible volunteers, anonymity number), listening in on its call when
 * the volunteer asks for support, and closing it (archiving one nobody took). Writing stays in the
 * écoute itself (« Ouvrir »).
 */
function EcouteMenu({ticket, supportAsked, onChanged}: { ticket: BoardTicket; supportAsked: boolean; onChanged: () => void }) {
    const confirm = useContext(BoardConfirm);
    const {room, join, leave} = useVoice();
    const [info, setInfo] = useState(false);
    const listening = room?.type === "ticket" && room.channelId === ticket.channelId;
    const label = `Écoute ${ticket.reference}`;
    // Waiting, nobody took it: archived at once, without transmission
    const archive = ticket.statusName === "waiting" && !ticket.volunteer;
    const close = async () => {
        if (!confirm) return;
        const name = ticket.volunteer?.name;
        if (!await confirm(archive ? {
            title: `Archiver l'écoute n°${ticket.reference} ?`,
            description: "Personne ne l'a prise en charge : elle est fermée et archivée sans transmission, avec votre nom. La personne ne peut plus écrire.",
            action: "Archiver",
            destructive: true,
        } : {
            title: `Fermer l'écoute n°${ticket.reference} ?`,
            description: `${name ? `L'écoute de ${name} se termine` : "L'écoute se termine"} : la personne ne peut plus écrire${name ? ` et ${name} rédige ensuite la transmission` : ""}. C'est irréversible.`,
            action: "Fermer l'écoute",
            destructive: true,
        })) return;
        try {
            const res = await apiFetch("/v1/tickets/close", {method: "POST", body: JSON.stringify({channelID: ticket.channelId, ...(archive ? {withoutTransmission: true} : {})})});
            if (!res?.success) throw new Error(res?.error || "refused");
            toast.success(archive ? `Écoute n°${ticket.reference} archivée` : `Écoute n°${ticket.reference} fermée`);
            if (listening) leave();
            onChanged();
        } catch {
            toast.error(archive ? "L'écoute n'a pas été archivée" : "L'écoute n'a pas été fermée");
        }
    };
    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button size="icon" variant="ghost" className="size-7 shrink-0" title="Autres actions"
                            aria-label={`Autres actions sur l'écoute n°${ticket.reference}`}>
                        <MoreHorizontal aria-hidden/>
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                    <DropdownMenuItem onSelect={() => setInfo(true)}>
                        <Info aria-hidden/> Informations de l&apos;écoute
                    </DropdownMenuItem>
                    {listening ? (
                        <DropdownMenuItem onSelect={() => leave()}>
                            <PhoneOff aria-hidden/> Quitter l&apos;appel
                        </DropdownMenuItem>
                    ) : ticket.callStartedAt && supportAsked ? (
                        <DropdownMenuItem onSelect={() => void join({type: "ticket", channelId: ticket.channelId, label, support: true})}>
                            <Headphones aria-hidden/> Rejoindre l&apos;appel en soutien
                        </DropdownMenuItem>
                    ) : null}
                    <DebriefItems ticket={ticket}/>
                    <DropdownMenuSeparator/>
                    <DropdownMenuItem variant="destructive" onSelect={() => void close()}>
                        {archive ? <Archive aria-hidden/> : <MessageCircleOff aria-hidden/>} {archive ? "Archiver l'écoute" : "Fermer l'écoute"}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <TicketInfoDialogOpen channelId={ticket.channelId} open={info} onOpenChange={setInfo} title={`Informations de l'écoute n°${ticket.reference}`}/>
        </>
    );
}

/**
 * A volunteer in an écoute, as one row: who and which écoute, the last message, then the
 * durations, the one thing to look at, and the actions. The last messages open below.
 */
function VolunteerRow({name, ticket, now, refreshKey, onChanged, preview}: {
    name: string;
    ticket: BoardTicket;
    now: number;
    refreshKey: string;
    onChanged: () => void;
    preview: boolean;
}) {
    const [open, setOpen] = useState(false);
    const call = ticket.callStartedAt ? since(ticket.callStartedAt, now) : null;
    const opened = since(ticket.createdAt, now);
    const flag = signal(ticket, now);
    const level = severity(flag);
    const last = ticket.lastMessages.at(-1);

    return (
        <li aria-label={`${name}, écoute n°${ticket.reference}`} draggable data-dive-target={ticket.channelId}
            onDragStart={(e) => startDrag(e, {kind: "ticket", id: ticket.id})}
            title="Glissez-la sur un nom de « Libres » pour la réattribuer"
            className={cn("border-l-4 px-4 py-2.5", level === 2 ? "border-l-destructive" : level === 1 ? "border-l-amber-500" : "border-l-transparent")}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="flex min-w-0 flex-1 items-baseline gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                        {call !== null ? <PhoneCall className="size-4 shrink-0 self-center text-primary" aria-label="En appel"/> : <Ear className="size-4 shrink-0 self-center text-primary" aria-hidden/>}
                        <span className="truncate">{name}</span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">n°{ticket.reference}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                    {flag && <Chip icon={flag.icon} tone={flag.tone}>{flag.text}</Chip>}
                    <Chip icon={Clock} title={`Ouverte à ${time(ticket.createdAt)}`}>
                        <strong className="tabular-nums">{span(opened)}</strong>
                    </Chip>
                    {call !== null && (
                        <Chip icon={PhoneCall} title="Durée de l'appel"
                              tone={call >= 2 * LONG_CALL_MS ? "alert" : call >= LONG_CALL_MS ? "warn" : undefined}>
                            <strong className="tabular-nums">{span(call)}</strong>
                        </Chip>
                    )}
                    <ReassignButton ticket={ticket} refreshKey={refreshKey} onAssigned={onChanged}/>
                    <DebriefButton ticket={ticket}/>
                    <Button asChild size="sm" variant="outline">
                        <DiveLink channelId={ticket.channelId}><MessageSquareText aria-hidden/> Ouvrir</DiveLink>
                    </Button>
                </div>
            </div>

            {/* The last message; the last few open below */}
            {preview && (last ? (
                <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
                        title={open ? "Replier les messages" : "Voir les derniers messages"}
                        className="mt-1 flex w-full items-center gap-1.5 rounded-md px-1 py-1 text-left text-sm hover:bg-muted">
                    <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden/>
                    {open ? <span className="flex-1 text-muted-foreground">Derniers messages</span> : (
                        <span className="min-w-0 flex-1 truncate">
                            <span className={cn("font-medium", last.author === "person" ? "text-primary" : "text-foreground")}>
                                {last.author === "person" ? "Personne" : last.author === "note" ? "Note" : last.name ?? "Bénévole"}
                            </span>
                            <span className="text-muted-foreground"> : </span>
                            {last.content}
                        </span>
                    )}
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">il y a {span(since(last.at, now))}</span>
                </button>
            ) : <p className="mt-1 px-1 text-sm text-muted-foreground">Aucun message pour l&apos;instant</p>)}
            {preview && open && <Messages messages={ticket.lastMessages} className="ml-3 mt-2"/>}
        </li>
    );
}

/** A free volunteer in « Libres »: an écoute dropped on them is theirs; dragged onto a waiting écoute, the same. */
function FreeVolunteer({person, onTicket}: { person: Present; onTicket: (ticketId: number, volunteer: { id: string; name: string }) => void }) {
    const drop = useDropTarget("ticket", (p) => p.kind === "ticket" && onTicket(p.id, person));
    return (
        <li draggable onDragStart={(e) => startDrag(e, {kind: "volunteer", id: person.id, name: person.name})} {...drop.props}
            className={cn("flex cursor-grab items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-sm transition-colors",
                drop.over ? "border-primary bg-primary/10" : "hover:bg-muted")}
            title="Déposez une écoute ici pour la lui attribuer, ou glissez ce nom sur une écoute">
            <UserCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden/>
            <span className="min-w-0 flex-1 truncate">{person.name}</span>
            {drop.over && <span className="text-xs text-primary">Attribuer</span>}
        </li>
    );
}

/**
 * The permanence's chat in its panel: drawn again only when the permanence changes, never with the
 * board (every 15 seconds, at each écoute's message, at each move of a tile while arranging).
 */
const BoardChat = memo(function BoardChat({channelId}: { channelId: string }) {
    return <Chat key={channelId} channelID={channelId} statusID={0} compact/>;
});

type WidgetView = {
    title: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
    tone?: "alert" | "warn" | "good";
    headerExtra?: React.ReactNode;
    options?: TileOption[];
    content: React.ReactNode;
};

export function LiveView({mayStats}: { mayStats: boolean }) {
    const {socket} = useSocket();
    const {join: joinVoice} = useVoice();
    // What the server says; on the fictional board (`demoAt`: when it was opened), its own data instead
    const [livePresence, setPresence] = useState<PresenceState | null>(null);
    /** The last reading failed: what is shown, if anything, may be out of date */
    const [failed, setFailed] = useState(false);
    const [liveTickets, setTickets] = useState<BoardTicket[]>([]);
    const {state: spectate, reload: reloadSpectate} = useSpectate();
    const [liveToday, setToday] = useState<Today | null>(null);
    const [now, setNow] = useState(() => Date.now());
    const [calling, setCalling] = useState(false);
    const [liveReception, setReception] = useState<Reception | null>(null);
    // Arranging outside a permanence: a fictional one, nothing read from the server nor sent to it
    const [demoAt, setDemoAt] = useState<number | null>(null);
    const demo = demoAt !== null;
    const [switching, setSwitching] = useState(false);
    const [confirm, confirmDialog] = useConfirm();
    const [askReinforcement, reinforcementDialog] = useReinforcementChoice();
    // The referent's own layout (one per kind of screen), saved on their account
    const {layout, update: setLayout, ready: layoutReady} = useLiveLayout();
    const [editing, setEditing] = useState(false);
    // The chat panel on a private conversation instead of the Chat Permanence (for the time of the page)
    const [direct, setDirect] = useState<DirectTarget | null>(null);
    const [gallery, setGallery] = useState(false);
    const [presets, setPresets] = useState(false);
    // While arranging, the bar to arrange takes the place of the permanence's, as high: nothing moves
    const headerRef = useRef<HTMLDivElement>(null);
    const [barHeight, setBarHeight] = useState(0);
    // The bars swap with a short animation, from the first time (not when the page opens)
    const [swapped, setSwapped] = useState(false);
    const startEditing = () => {
        setBarHeight(headerRef.current?.offsetHeight ?? 0);
        setSwapped(true);
        setEditing(true);
    };
    const [flash, setFlash] = useState<WidgetId | null>(null);
    const board = layoutReady && (demo || (!!livePresence?.permanence && !!livePresence.me?.manager));
    // The room there is: the row (board and chat), the widgets' grid; side by side from 1280 px
    const rowRef = useRef<HTMLDivElement>(null);
    const gridRef = useRef<HTMLDivElement>(null);
    const [rowWidth, setRowWidth] = useState(0);
    const [gridWidth, setGridWidth] = useState(0);
    const [sideBySide, setSideBySide] = useState(false);
    const columns = columnsFor(gridWidth || MIN_COLUMN_PX);
    const screenKind = screenFor(columns);
    const screen = screenLayout(layout, screenKind);
    // The permanence's chat fills the height left on the screen, beside the board
    // Side by side, the board and the chat fill the screen's height: the chat stays put, only the
    // widgets scroll (in their own area)
    useFitToScreen(rowRef, {min: 480, ready: board});
    useEffect(() => {
        if (!board) return;
        const wide = window.matchMedia("(min-width: 1280px)");
        const measure = () => {
            setSideBySide(wide.matches);
            setRowWidth(rowRef.current?.clientWidth ?? 0);
            setGridWidth(gridRef.current?.clientWidth ?? 0);
        };
        measure();
        const observer = new ResizeObserver(measure);
        if (rowRef.current) observer.observe(rowRef.current);
        if (gridRef.current) observer.observe(gridRef.current);
        wide.addEventListener("change", measure);
        return () => {
            observer.disconnect();
            wide.removeEventListener("change", measure);
        };
    }, [board, screen.chat.hidden]);

    /** Changes the layout of this kind of screen only */
    const change = (next: (s: ScreenLayout) => ScreenLayout) => setLayout(l => {
        const current = screenLayout(l, screenKind);
        const changed = next(current);
        // Nothing changed: nothing to draw again nor to save
        return changed === current ? l : withScreen(l, screenKind, changed);
    });
    const {dragging, start: startTileDrag} = useTileDrag((id, before) => change(s => moveBefore(s, id, before)));
    // The other tiles slide to their new place
    useSlide(gridRef, `${columns}|${screen.tiles.map(t => `${t.id}:${t.size}:${t.collapsed ? 1 : 0}`).join(",")}`, dragging);

    // Escape ends arranging, as « Terminé »
    useEffect(() => {
        if (!editing) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape" && !gallery && !presets) {
                setEditing(false);
                setDemoAt(null);
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [editing, gallery, presets]);

    const shownIds = screen.tiles.map(t => t.id);
    const wants = (...ids: WidgetId[]) => ids.some(id => shownIds.includes(id));
    const liveEvening = useEvening(board && !demo && wants("timeline", "schedule", "evening"));
    const liveSupport = useSupportRequests();

    const load = useCallback(() => Promise.all([
        apiFetch("/v1/permanence/presence").then(res => {
            setPresence(res);
            return true;
        }, () => false),
        apiFetch("/v1/permanence/reception").then(setReception, () => undefined),
        // The active managers only: anyone else gets nothing (#333)
        apiFetch("/v1/permanence/board").then(res => {
            setTickets(res?.tickets ?? []);
            return true;
        }, e => {
            // Refused: not for this reader. Otherwise the écoutes last read stay, never "none"
            if (e?.status !== 401 && e?.status !== 403) return false;
            setTickets([]);
            return true;
        }),
    ]).then(([presenceRead, , boardRead]) => setFailed(!presenceRead || !boardRead)), []);

    useEffect(() => {
        const first = setTimeout(() => void load(), 0);
        const tick = setInterval(() => setNow(Date.now()), TICK_MS);
        // The permanence may start or end while the page is open
        const refresh = setInterval(() => void load(), 60_000);
        const onChange = () => void load();
        // Messages (sent, edited, deleted) update the écoutes' last messages, gathered over a second
        let pending: ReturnType<typeof setTimeout> | null = null;
        const onMessage = () => {
            if (pending) return;
            pending = setTimeout(() => {
                pending = null;
                void load();
            }, 1000);
        };
        // Who is there, new écoutes, assignments, closings, calls, the reception paused or resumed
        // by another manager (or from the phone)
        const changes = ["presenceUpdate", "updateRequest", "permissionsUpdate", "ticketVoice", "receptionUpdate",
            "ticketOpened", "ticketStatusUpdate", "ticketClosed"];
        const messages = ["message", "messageEdit", "messageDelete"];
        for (const e of changes) socket?.on(e, onChange);
        for (const e of messages) socket?.on(e, onMessage);
        return () => {
            clearTimeout(first);
            clearInterval(tick);
            clearInterval(refresh);
            if (pending) clearTimeout(pending);
            for (const e of changes) socket?.off(e, onChange);
            for (const e of messages) socket?.off(e, onMessage);
        };
    }, [socket, load]);

    useEffect(() => {
        if (!mayStats) return;
        const start = new Date();
        apiFetch(`/v1/admin/stats?start=${isoDay(start)}&end=${encodeURIComponent(start.toISOString())}&interval=day`)
            .then((res: Today) => setToday({volume: res.volume, totalDuration: res.totalDuration}), () => undefined);
    }, [mayStats]);

    if (!livePresence && failed) {
        return <LoadError title="La permanence n'a pas pu être chargée" onRetry={() => void load()}/>;
    }

    if (!livePresence || !layoutReady) {
        return (
            <div className="space-y-4">
                <Skeleton className="h-12"/>
                <div className="grid gap-4 lg:grid-cols-3"><Skeleton className="h-64 lg:col-span-2"/><Skeleton className="h-64"/></div>
            </div>
        );
    }

    const demoData = demoAt !== null ? demoBoard(demoAt) : null;
    const presence = demoData?.presence ?? livePresence;
    const tickets = demoData?.tickets ?? liveTickets;
    const reception = demoData?.reception ?? liveReception;
    const today = demoData?.today ?? liveToday;
    const evening = demoData?.evening ?? liveEvening;
    const supportRequests = demoData ? [] : liveSupport;
    // Arranging the board on a fictional permanence, for those who may be referents
    const arrangeOffline = presence.me?.canManage ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 p-3 text-sm">
            <LayoutGrid className="size-5 shrink-0 text-muted-foreground" aria-hidden/>
            <p className="min-w-0 flex-1">
                Préparez votre tableau sans attendre la permanence : sur une permanence fictive (des données inventées), vous placez les widgets
                comme vous voulez. Seule la disposition est enregistrée.
            </p>
            <Button size="sm" variant="outline" onClick={() => {
                setDemoAt(Date.now());
                setSwapped(false);
                setEditing(true);
            }}>
                <LayoutGrid aria-hidden/> Personnaliser l&apos;affichage
            </Button>
        </div>
    ) : null;

    const stale = failed && !demo ? (
        <LoadError inline title="L'affichage n'est peut-être plus à jour" onRetry={() => void load()}
                   detail="Le serveur ne répond pas. Un nouvel essai part chaque minute."/>
    ) : null;

    const {permanence, team} = presence;
    if (!permanence) {
        // Closed early by mistake, or the team is back: it runs again until its planned end
        const closed = demo ? null : reception?.closed ?? null;
        const reopenPermanence = async () => {
            if (!closed) return;
            if (!await confirm({
                title: "Rouvrir la permanence ?",
                description: `« ${closed.title} » reprend jusqu'à ${time(closed.plannedEnd)}, comme prévu au planning : les nouvelles écoutes sont de nouveau possibles, sur le site comme sur Discord, et l'équipe présente retrouve la permanence.`,
                action: "Rouvrir",
            })) return;
            setSwitching(true);
            try {
                await apiFetch("/v1/permanence/reopen", {method: "POST", body: JSON.stringify({eventId: closed.id})});
                toast.success("La permanence est rouverte");
                void load();
            } catch (e) {
                toast.error((e as Error).message === "not_closed"
                    ? "Cette permanence ne peut plus être rouverte : son heure de fin prévue est passée, ou une autre a commencé."
                    : "La permanence n'a pas pu être rouverte.");
                void load();
            } finally {
                setSwitching(false);
            }
        };
        return (
            <>
                {stale}
                <Card>
                    <CardHeader>
                        <CardTitle>{closed ? "Permanence fermée" : "Aucune permanence en cours"}</CardTitle>
                        <CardDescription>
                            {closed
                                ? `« ${closed.title} » a été fermée à ${time(closed.closedAt)}, avant la fin prévue à ${time(closed.plannedEnd)}.${closed && reception?.canReopen ? " Vous pouvez la rouvrir jusque-là." : ""}`
                                : "Le tableau de bord se remplit pendant les permanences."}
                        </CardDescription>
                    </CardHeader>
                    {(closed && reception?.canReopen || arrangeOffline) && (
                        <CardContent className="space-y-4">
                            {closed && reception?.canReopen && (
                                <Button disabled={switching} onClick={() => void reopenPermanence()}>
                                    <PlayCircle aria-hidden/> Rouvrir la permanence
                                </Button>
                            )}
                            {arrangeOffline}
                        </CardContent>
                    )}
                </Card>
                {confirmDialog}
            </>
        );
    }

    if (!presence.me?.manager) {
        const managers = presence.managers ?? [];
        return (
            <>{stale}<Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2"><ShieldCheck className="size-5" aria-hidden/> Réservé au référent de la permanence</CardTitle>
                    <CardDescription>
                        {managers.length
                            ? `${managers.map(m => m.name).join(" et ")} ${managers.length > 1 ? "tiennent" : "tient"} la permanence.${presence.me?.present ? " Vous y êtes comme écoutant·e." : ""}`
                            : "Personne ne tient le rôle de référent : les nouvelles écoutes attendent."}
                        {" "}Le suivi des écoutes est pour le référent actif ;{" "}
                        {presence.me?.present ? "présent·e à la permanence, vous pouvez prendre le rôle." : "rejoignez la permanence pour pouvoir prendre le rôle."}
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4"><PermanencePresence/>{arrangeOffline}</CardContent>
            </Card></>
        );
    }

    const waiting = tickets.filter(t => t.statusName === "waiting").sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const started = tickets.filter(t => t.statusName === "started");
    const closed = tickets.filter(t => t.statusName === "closed");
    const longest = waiting.length ? since(waiting[0].createdAt, now) : 0;
    const available = team?.present.filter(p => p.status === "available") ?? [];
    const remaining = new Date(permanence.end).getTime() - now;
    // The free volunteers' list changes who may take an écoute: re-asked when it changes
    const refreshKey = available.map(p => p.id).join(",");
    const reload = () => void load();

    // Volunteers in an écoute, in the order the referent chose
    const sort = optionOf(screen, "listening", "sort");
    const inProgress = started
        .map(t => ({ticket: t, name: t.volunteer?.name ?? "Bénévole", level: severity(signal(t, now))}))
        .sort((a, b) => sort === "name" ? a.name.localeCompare(b.name, "fr")
            : sort === "duration" ? a.ticket.createdAt.localeCompare(b.ticket.createdAt)
                : b.level - a.level || a.ticket.createdAt.localeCompare(b.ticket.createdAt));
    const needLook = inProgress.filter(x => x.level > 0).length;
    const endedAt = (t: BoardTicket) => t.endedAt ?? t.createdAt;
    const transmissions = [...closed].sort((a, b) => optionOf(screen, "transmissions", "sort") === "newest"
        ? endedAt(b).localeCompare(endedAt(a)) : endedAt(a).localeCompare(endedAt(b)));

    const calls = presence.reinforcement ?? null;
    const callReinforcement = async () => {
        const already = calls && calls.count > 0
            ? `Déjà ${calls.count} appel${calls.count > 1 ? "s" : ""} à renfort pendant cette permanence${calls.lastAt ? ` (le dernier à ${time(calls.lastAt)})` : ""}. `
            : "";
        // « Renfort classique » or « Renfort vocal »
        const kind = await askReinforcement(`${already}${waiting.length ? `${waiting.length} écoute${waiting.length > 1 ? "s attendent" : " attend"}, ` : ""}${available.length} bénévole${available.length > 1 ? "s" : ""} disponible${available.length > 1 ? "s" : ""}.`);
        if (!kind) return;
        setCalling(true);
        try {
            const res = await apiFetch("/v1/permanence/reinforcement", {method: "POST", body: JSON.stringify({kind})});
            reload();
            toast.success(res.sent === 0
                ? kind === "voice"
                    ? "Appel envoyé, mais personne n'a pu être prévenu : aucun bénévole absent ne s'est dit disponible pour un renfort vocal, ou ils ont mis en pause les appels."
                    : "Appel envoyé, mais personne n'a pu être prévenu : les bénévoles absents ont désactivé ou mis en pause les appels, ou n'ont pas l'application."
                : `${res.sent} bénévole${res.sent > 1 ? "s ont" : " a"} reçu l'appel${kind === "voice" ? " au renfort vocal" : ""}.`);
        } catch (e) {
            const code = (e as Error).message;
            toast.error(code === "too_soon"
                ? "Un appel de ce type vient d'être envoyé pour cette permanence : le suivant sera possible dans quelques minutes."
                : code === "no_permanence" ? "La permanence n'est plus en cours." : "L'appel n'a pas pu être envoyé.");
        } finally {
            setCalling(false);
        }
    };
    // Reinforcement is the first action when people wait and nobody is free
    const shortHanded = waiting.length > 0 && available.length === 0;

    // Reception of new écoutes: paused while the team is overwhelmed, the permanence going on
    const cutoffAt = reception?.cutoffAt ?? null;
    // The last minutes: no new écoute any more, whatever the pause (the 15-second tick moves it)
    const cutOff = !!reception?.cutOff || (!!cutoffAt && now >= new Date(cutoffAt).getTime());
    const paused = !!reception?.paused && !cutOff;
    const setPaused = async (pause: boolean) => {
        if (pause && !await confirm({
            title: "Suspendre les nouvelles écoutes ?",
            description: `Personne ne pourra plus ouvrir d'écoute, ni depuis le site ni avec le bouton « Ouvrir une écoute » de Discord, qui laisse place au message d'information pour les guides et les modérateurs. La permanence continue : ${started.length ? plural(started.length, "écoute en cours continue", "écoutes en cours continuent") : "les écoutes en cours continuent"}${waiting.length ? `, ${plural(waiting.length, "écoute en attente reste", "écoutes en attente restent")} à attribuer` : ""}. Vous pourrez reprendre à tout moment.`,
            action: "Suspendre",
        })) return;
        setSwitching(true);
        try {
            setReception(await apiFetch("/v1/permanence/reception", {method: "POST", body: JSON.stringify({paused: pause})}));
            toast.success(pause ? "Nouvelles écoutes suspendues" : "Les écoutes sont de nouveau ouvertes");
        } catch (e) {
            toast.error((e as Error).message === "no_permanence" ? "La permanence n'est plus en cours." : "Le changement n'a pas pu être enregistré.");
        } finally {
            setSwitching(false);
        }
    };
    const closePermanence = async () => {
        const ok = await confirm({
            title: "Fermer la permanence maintenant ?",
            description: `Elle devait se terminer à ${time(permanence.end)}. Elle se termine maintenant : plus aucune nouvelle écoute, sur le site comme sur Discord, jusqu'à la prochaine permanence. ${started.length ? `${plural(started.length, "écoute en cours continue", "écoutes en cours continuent")} jusqu'à ${started.length > 1 ? "leur" : "sa"} fin` : "Les écoutes en cours continuent"}${waiting.length ? ` ; ${plural(waiting.length, "écoute en attente reste", "écoutes en attente restent")} à attribuer, comme après chaque permanence` : ""}. Sur Discord, le message d'information est affiché jusqu'à ${time(permanence.end)}. Vous pourrez la rouvrir depuis cette page jusqu'à cette heure-là.`,
            action: "Fermer la permanence",
            destructive: true,
        });
        if (!ok) return;
        setSwitching(true);
        try {
            await apiFetch("/v1/permanence/close", {method: "POST", body: JSON.stringify({eventId: permanence.id})});
            toast.success("La permanence est fermée");
            reload();
        } catch (e) {
            toast.error((e as Error).message === "no_permanence" ? "La permanence n'est plus en cours." : "La permanence n'a pas pu être fermée.");
        } finally {
            setSwitching(false);
        }
    };
    // A debrief asked of an écoute's volunteer: in our private conversation, opened in the chat panel
    const requestDebrief = async (ticket: BoardTicket, kind: DebriefKind) => {
        const volunteer = ticket.volunteer;
        if (!volunteer) return;
        try {
            const res = await openDirectMessageAction(volunteer.id);
            if (!res.channelId) return void toast.error(res.error || "La conversation n'a pas pu être ouverte.");
            const sent = await apiFetch("/v1/messages", {method: "POST", body: JSON.stringify({channelId: res.channelId, content: debriefText(ticket, kind)})});
            if (!sent?.success) throw new Error(sent?.error || "refused");
            toast.success(`Débrief ${kind === "voice" ? "vocal" : "écrit"} demandé à ${volunteer.name}`);
            setDirect({channelId: res.channelId, name: volunteer.name});
            // The chat panel hidden: shown, so the answer is seen
            if (screen.chat.hidden) change(s => ({...s, chat: {...s.chat, hidden: false}}));
        } catch {
            toast.error("La demande de débrief n'a pas pu être envoyée.");
        }
    };
    // The rare actions, in « ⋯ »
    const releaseRole = async () => {
        if (!await confirm({
            title: "Ne plus être référent·e ?",
            description: (presence.managers ?? []).length > 1
                ? "L'autre référent·e continue de tenir la permanence."
                : "Plus personne ne tiendra le rôle : les nouvelles écoutes attendront. Si quelqu'un vous remplace, passez-lui plutôt la main depuis l'équipe.",
            action: "Quitter le rôle",
        })) return;
        setSwitching(true);
        try {
            await apiFetch("/v1/permanence/managers", {method: "POST", body: JSON.stringify({action: "release"})});
            toast.success("Vous n'êtes plus référent de la permanence");
            reload();
        } catch (e) {
            toast.error(MANAGER_ERRORS[(e as Error).message] ?? "Le référent n'a pas pu être changé");
        } finally {
            setSwitching(false);
        }
    };
    const leavePermanence = async () => {
        if (!await confirm({
            title: "Quitter la permanence ?",
            description: "Vous ne recevrez plus d'écoutes et vous quittez le rôle de référent·e.",
            action: "Quitter la permanence",
        })) return;
        setSwitching(true);
        try {
            await apiFetch("/v1/permanence/leave", {method: "POST", body: "{}"});
            reload();
        } catch (e) {
            toast.error((e as Error).message === "in_ticket"
                ? "Impossible pendant une écoute : fermez-la ou faites-la réattribuer d'abord."
                : "La présence n'a pas pu être mise à jour");
        } finally {
            setSwitching(false);
        }
    };

    // An écoute dropped on a free volunteer: theirs (one in progress: after a word of confirmation)
    const dropTicket = async (ticketId: number, volunteer: { id: string; name: string }) => {
        const ticket = tickets.find(t => t.id === ticketId);
        if (!ticket) return;
        if (ticket.statusName === "started" && !await confirm({
            title: `Réattribuer l'écoute n°${ticket.reference} à ${volunteer.name} ?`,
            description: `${ticket.volunteer?.name ?? "Le ou la bénévole"} n'y sera plus ; ${volunteer.name} la reprend où elle en est.`,
            action: "Réattribuer",
        })) return;
        if (await assignTicket(ticket, volunteer, confirm)) reload();
    };

    // What calls for the referent now, the most pressing first
    const alerts: Alert[] = [];
    for (const r of supportRequests) {
        const label = `Écoute ${String(r.ticketId).padStart(5, "0")}`;
        alerts.push({
            key: `support-${r.channelId}`, tone: "alert", icon: LifeBuoy,
            text: `${r.volunteerName} demande du soutien`, detail: `${label} en vocal, depuis ${time(r.at)}`,
            action: (
                <Button size="sm" variant="outline" onClick={() => void joinVoice({type: "ticket", channelId: r.channelId, label, support: true})}>
                    <Ear aria-hidden/> Écouter l&apos;appel
                </Button>
            ),
        });
    }
    if (shortHanded) {
        alerts.push({
            key: "short", tone: "alert", icon: Users,
            text: `Personne n'est libre : ${plural(waiting.length, "écoute attend", "écoutes attendent")}`,
            action: <Button size="sm" onClick={() => void callReinforcement()} disabled={calling}><Megaphone aria-hidden/> Renfort</Button>,
        });
    }
    for (const t of waiting) {
        const waited = since(t.createdAt, now);
        if (waited >= LONG_WAIT_MS) alerts.push({key: `wait-${t.id}`, tone: "alert", icon: Hourglass, text: `Écoute n°${t.reference} attend depuis ${span(waited)}`, href: `/app/ticket/${t.channelId}`});
    }
    for (const {ticket, name, level} of inProgress) {
        const s = signal(ticket, now);
        if (s && level > 0) alerts.push({key: `listen-${ticket.id}`, tone: level === 2 ? "alert" : "warn", icon: s.icon, text: `${name} · ${s.text}`, detail: `Écoute n°${ticket.reference}`, href: `/app/ticket/${ticket.channelId}`});
    }
    for (const t of closed) {
        if (t.endedAt && since(t.endedAt, now) >= LATE_TRANSMISSION_MS) {
            alerts.push({key: `tr-${t.id}`, tone: "warn", icon: NotebookPen, text: `Transmission de ${t.volunteer?.name ?? "l'écoute"} à rédiger depuis ${span(since(t.endedAt, now))}`, detail: `Écoute n°${t.reference}`, href: `/app/ticket/${t.channelId}`});
        }
    }
    const order = {alert: 0, warn: 1, info: 2};
    alerts.sort((a, b) => order[a.tone] - order[b.tone]);

    // Only the widgets this member may have (« Aujourd'hui »: the statistics)
    const mayHave = (id: WidgetId) => id !== "today" || mayStats;
    const tiles = screen.tiles.filter(t => mayHave(t.id));
    const on = (id: WidgetId) => tiles.some(t => t.id === id);
    const go = (id: string) => {
        const target = id as WidgetId;
        if (screen.tiles.find(t => t.id === target)?.collapsed) change(s => updateTile(s, target, {collapsed: false}));
        document.querySelector(`[data-tile="${target}"]`)?.scrollIntoView({behavior: "smooth", block: "nearest"});
        setFlash(target);
        setTimeout(() => setFlash(f => (f === target ? null : f)), 1700);
    };
    const counters: Counter[] = [
        {key: "waiting", value: String(waiting.length), label: "en attente", tone: waiting.length ? (longest >= LONG_WAIT_MS ? "alert" : "warn") : undefined, target: on("waiting") ? "waiting" : null},
        ...(waiting.length ? [{key: "longest", value: span(longest), label: "attente la plus longue", tone: longest >= LONG_WAIT_MS ? "alert" as const : undefined, target: on("waiting") ? "waiting" : null}] : []),
        {key: "free", value: String(available.length), label: available.length > 1 ? "libres" : "libre", tone: available.length ? "good" : waiting.length ? "alert" : undefined, target: on("free") ? "free" : null},
        {key: "listening", value: String(started.length), label: "en écoute", target: on("listening") ? "listening" : null},
        ...(needLook ? [{key: "look", value: String(needLook), label: "à surveiller", tone: "warn" as const, target: on("listening") ? "listening" : null}] : []),
        ...(alerts.length && on("alerts") ? [{key: "alerts", value: String(alerts.length), label: alerts.length > 1 ? "alertes" : "alerte", tone: "alert" as const, target: "alerts"}] : []),
        ...(closed.length ? [{key: "tr", value: String(closed.length), label: closed.length > 1 ? "transmissions à rédiger" : "transmission à rédiger", target: on("transmissions") ? "transmissions" : null}] : []),
    ];

    const tileOf = (id: WidgetId) => screen.tiles.find(t => t.id === id);
    const opt = (key: string, label: string, value: string, choices: [string, string][]): TileOption =>
        ({key, label, value, choices: choices.map(([v, l]) => ({value: v, label: l}))});

    const views: Record<WidgetId, () => WidgetView> = {
        stats: () => ({
            title: "Compteurs", icon: BarChart3,
            content: <StatsWidget counters={counters} onGo={go} vertical={tileOf("stats")?.size === "s"}/>,
        }),
        alerts: () => ({
            title: "Alertes", icon: Bell, count: alerts.length || undefined,
            tone: alerts.some(a => a.tone === "alert") ? "alert" : alerts.length ? "warn" : undefined,
            content: <AlertsWidget alerts={alerts}/>,
        }),
        waiting: () => {
            const showMessages = optionOf(screen, "waiting", "messages") === "shown";
            return {
                title: "À attribuer", icon: Hourglass, count: waiting.length,
                tone: waiting.length ? (longest >= LONG_WAIT_MS ? "alert" : "warn") : undefined,
                options: [opt("messages", "Messages de la personne", showMessages ? "shown" : "hidden", [["shown", "Affichés"], ["hidden", "Masqués"]])],
                content: waiting.length === 0
                    ? <Empty>Personne n&apos;attend : toutes les écoutes ont un·e bénévole.</Empty>
                    : (
                        <div className="space-y-2 p-3">
                            {waiting.map(t => <WaitingTicket key={t.id} ticket={t} now={now} refreshKey={refreshKey} onChanged={reload} confirm={confirm} showMessages={showMessages}/>)}
                        </div>
                    ),
            };
        },
        listening: () => {
            const preview = optionOf(screen, "listening", "previews") === "shown";
            return {
                title: "En écoute", icon: Ear, count: started.length, tone: inProgress.some(x => x.level === 2) ? "alert" : needLook ? "warn" : undefined,
                options: [
                    opt("sort", "Trier", sort, [["signal", "Ce qui demande un regard d'abord"], ["duration", "Les plus longues d'abord"], ["name", "Par nom"]]),
                    opt("previews", "Dernier message", preview ? "shown" : "hidden", [["shown", "Affiché"], ["hidden", "Masqué"]]),
                ],
                content: inProgress.length === 0
                    ? <Empty>Aucune écoute en cours.</Empty>
                    : (
                        <ul className="divide-y">
                            {inProgress.map(({ticket, name}) => (
                                <VolunteerRow key={ticket.id} name={name} ticket={ticket} now={now} refreshKey={refreshKey} onChanged={reload} preview={preview}/>
                            ))}
                        </ul>
                    ),
            };
        },
        free: () => ({
            title: "Libres", icon: UserCheck, count: available.length, tone: available.length ? "good" : waiting.length ? "alert" : undefined,
            content: available.length === 0
                ? <Empty>{team?.present.length ? "Toute l'équipe présente est en écoute." : "Personne n'a encore rejoint la permanence."}</Empty>
                : (
                    <div className="p-2">
                        <ul className="space-y-0.5">
                            {available.map(p => <FreeVolunteer key={p.id} person={p} onTicket={(id, v) => void dropTicket(id, v)}/>)}
                        </ul>
                        {(waiting.length > 0 || started.length > 0) && (
                            <p className="px-2 pt-2 text-xs text-muted-foreground">Glissez une écoute sur un nom pour la lui attribuer.</p>
                        )}
                    </div>
                ),
        }),
        transmissions: () => ({
            title: "Transmissions à rédiger", icon: NotebookPen, count: closed.length,
            options: [opt("sort", "Trier", optionOf(screen, "transmissions", "sort"), [["oldest", "Les plus anciennes d'abord"], ["newest", "Les plus récentes d'abord"]])],
            content: closed.length === 0 ? <Empty>Toutes les transmissions sont rédigées.</Empty> : (
                <ul className="space-y-0.5 p-2">
                    {transmissions.map(t => {
                        const late = !!t.endedAt && since(t.endedAt, now) >= LATE_TRANSMISSION_MS;
                        return (
                            <li key={t.id} data-dive-target={t.channelId} className="flex items-center gap-1">
                                <DiveLink channelId={t.channelId} className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent">
                                    <NotebookPen className="size-4 shrink-0 text-sky-700 dark:text-sky-400" aria-hidden/>
                                    <span className="min-w-0 flex-1 truncate">{t.volunteer?.name ?? "Bénévole"} <span className="text-xs text-muted-foreground">n°{t.reference}</span></span>
                                    {t.endedAt && (
                                        <span className={cn("shrink-0 text-xs tabular-nums", late ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}
                                              title={`Terminée vers ${time(t.endedAt)}`}>
                                            {span(since(t.endedAt, now))}
                                        </span>
                                    )}
                                </DiveLink>
                                <DebriefButton ticket={t} compact/>
                            </li>
                        );
                    })}
                </ul>
            ),
        }),
        expected: () => ({
            title: "Attendus", icon: Clock, count: team?.expected.length ?? 0,
            content: !team || team.expected.length === 0 ? <Empty>Tous les inscrits sont arrivés.</Empty> : (
                <ul className="space-y-0.5 p-2">
                    {team.expected.map(p => (
                        <li key={p.id} className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground">
                            <Clock className="size-4" aria-hidden/> {p.name}
                        </li>
                    ))}
                </ul>
            ),
        }),
        schedule: () => ({
            title: "Planning de la soirée", icon: CalendarClock, count: evening?.schedule.length,
            content: <ScheduleWidget items={evening?.schedule ?? null} now={now}/>,
        }),
        timeline: () => {
            const show = optionOf(screen, "timeline", "show");
            return {
                title: "Chronologie", icon: History,
                options: [opt("show", "Afficher", show, [["all", "Tout"], ["ecoutes", "Les écoutes"], ["team", "L'équipe"]])],
                content: <TimelineWidget items={evening?.timeline ?? null} show={show}/>,
            };
        },
        notes: () => ({
            title: "Notes", icon: StickyNote,
            content: demo
                ? <p className="m-3 h-[calc(100%-1.5rem)] rounded-md border p-3 text-sm text-muted-foreground">Rappeler à Noé sa transmission. Point avec Sam en fin de soirée.</p>
                : <NotesWidget eventId={permanence.id}/>,
        }),
        clock: () => ({
            title: "Horloge", icon: Timer,
            content: <ClockWidget start={permanence.start} end={permanence.end} cutoffAt={cutoffAt} paused={paused} band={tileOf("clock")?.size === "band"}/>,
        }),
        evening: () => ({
            title: "Bilan de la soirée", icon: TrendingUp,
            content: <EveningWidget summary={evening ? evening.summary ?? null : undefined} narrow={tileOf("evening")?.size === "s"}/>,
        }),
        team: () => {
            const managerIds = new Set((presence.managers ?? []).map(m => m.id));
            const members = (team?.present ?? []).map(p => ({id: p.id, name: p.name, manager: managerIds.has(p.id), ticket: p.ticket}));
            return {
                title: "Équipe", icon: Users, count: members.length,
                options: [opt("sort", "Trier", optionOf(screen, "team", "sort"), [["state", "Référent·es, en écoute, libres"], ["name", "Par nom"]])],
                content: <TeamWidget members={members} sort={optionOf(screen, "team", "sort")}/>,
            };
        },
        watch: () => {
            const columns = optionOf(screen, "watch", "columns");
            const withWaiting = optionOf(screen, "watch", "show") === "all";
            const messagesOf = (channelId: string) => demoData?.conversations[channelId] ?? (demo ? [] : undefined);
            // Waiting for a volunteer first (when followed), then those that call for a look, then the longest
            const ecoutes = [
                ...(withWaiting ? waiting : []).map(t => {
                    const waited = since(t.createdAt, now);
                    return {
                        channelId: t.channelId, reference: t.reference, volunteerName: "En attente", createdAt: t.createdAt, callStartedAt: null,
                        waiting: true, messages: messagesOf(t.channelId),
                        signal: {text: `Attend depuis ${span(waited)}`, level: (waited >= LONG_WAIT_MS ? 2 : 1) as 1 | 2},
                    };
                }),
                ...[...inProgress]
                    .sort((a, b) => b.level - a.level || a.ticket.createdAt.localeCompare(b.ticket.createdAt))
                    .map(({ticket, name, level}) => {
                        const s = signal(ticket, now);
                        return {
                            channelId: ticket.channelId, reference: ticket.reference, volunteerName: name, createdAt: ticket.createdAt,
                            callStartedAt: ticket.callStartedAt, messages: messagesOf(ticket.channelId),
                            signal: s && level > 0 ? {text: s.text, level: level as 1 | 2} : null,
                        };
                    }),
            ];
            return {
                title: "Écoutes en parallèle", icon: Columns3, count: ecoutes.length,
                options: [
                    opt("columns", "Colonnes", columns, [["auto", "Autant que la place permet"], ["2", "2 écoutes"], ["3", "3 écoutes"], ["4", "4 écoutes"]]),
                    opt("show", "Écoutes suivies", withWaiting ? "all" : "started", [["started", "En cours"], ["all", "En cours et en attente"]]),
                ],
                content: (
                    <WatchWidget ecoutes={ecoutes} count={columns} action={(w) => {
                        const ticket = tickets.find(t => t.channelId === w.channelId);
                        return ticket ? (
                            <>
                                <ReassignButton ticket={ticket} refreshKey={refreshKey} onAssigned={reload} compact/>
                                <EcouteMenu ticket={ticket} onChanged={reload}
                                            supportAsked={supportRequests.some(r => r.channelId === ticket.channelId)}/>
                            </>
                        ) : null;
                    }}/>
                ),
            };
        },
        resources: () => ({
            title: "Numéros utiles", icon: Phone,
            content: <ResourcesWidget/>,
        }),
        today: () => ({
            title: "Aujourd'hui", icon: ListChecks,
            content: today ? (
                <div className="grid grid-cols-2 gap-3 p-4">
                    <div><div className="text-xl font-semibold tabular-nums">{today.volume}</div><div className="text-sm text-muted-foreground">écoutes</div></div>
                    <div><div className="text-xl font-semibold tabular-nums">{span(today.totalDuration * 1000)}</div><div className="text-sm text-muted-foreground">durée totale</div></div>
                </div>
            ) : <Empty>Chargement…</Empty>,
        }),
    };

    const chatShown = !screen.chat.hidden;
    const chatWidth = chatWidthIn(screen.chat.width, rowWidth);
    // Dragging the chat's edge (or the arrow keys on it) sets its width; a double click, the default
    const resizeChat = (width: number | null) => change(s => ({...s, chat: {...s.chat, width: width === null ? null : chatWidthIn(width, rowWidth)}}));
    const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!rowRef.current || e.button !== 0) return;
        e.preventDefault();
        // From the width at the grab: the chat follows the pointer without jumping
        const startX = e.clientX, startWidth = chatWidth;
        const handle = e.currentTarget;
        handle.setPointerCapture(e.pointerId);
        const onMove = (ev: PointerEvent) => resizeChat(startWidth + startX - ev.clientX);
        const onUp = () => {
            handle.removeEventListener("pointermove", onMove);
            handle.removeEventListener("pointerup", onUp);
            document.body.style.removeProperty("user-select");
        };
        document.body.style.userSelect = "none";
        handle.addEventListener("pointermove", onMove);
        handle.addEventListener("pointerup", onUp);
    };

    const renderTile = (tile: TileLayout, index: number) => {
        const view = views[tile.id]();
        return (
            <Tile key={tile.id} tile={tile} columns={columns} index={index} editing={editing} dragging={dragging === tile.id}
                  title={view.title} icon={view.icon} count={view.count} tone={view.tone} headerExtra={view.headerExtra} options={view.options}
                  flash={flash === tile.id}
                  onOption={(key, value) => change(s => updateTile(s, tile.id, {options: {...tile.options, [key]: value}}))}
                  onCollapse={(collapsed) => change(s => updateTile(s, tile.id, {collapsed: collapsed || undefined}))}
                  onRemove={() => {
                      change(s => removeTile(s, tile.id));
                      if (!editing) toast(`« ${view.title} » est retiré du tableau`, {description: "« Modifier la disposition » › « Ajouter un widget » pour le remettre."});
                  }}
                  onResize={(size: SizeId) => change(s => updateTile(s, tile.id, {size}))}
                  onLongPress={startEditing}
                  onDragStart={(e) => startTileDrag(tile.id, e)}
                  onKeyMove={(step) => change(s => moveBy(s, tile.id, step))}>
                {view.content}
            </Tile>
        );
    };

    return (
        <div ref={rowRef} className="flex flex-col gap-6 xl:h-[var(--fit-height,40rem)] xl:flex-row xl:items-stretch xl:gap-0">
            <div className="flex min-w-0 flex-1 flex-col gap-4 xl:min-h-0">
                {confirmDialog}
                {reinforcementDialog}
                {stale}

                {/* The permanence in one line, who runs it and the team, the frequent actions; the rare ones in « ⋯ ».
                    Hidden while arranging (kept, not reloaded), the bar to arrange in its place */}
                {!demo && <div ref={headerRef} className={cn("space-y-2 rounded-xl border bg-muted/30 px-3 py-2", editing ? "hidden" : swapped && "bar-swap-back")}>
                    <div className="flex flex-wrap items-center gap-2">
                        <p className="mr-auto min-w-0 text-sm font-medium">
                            {permanence.title} · {time(permanence.start)} – {time(permanence.end)}
                            <span className="text-muted-foreground"> · {remaining > 0 ? `fin dans ${span(remaining)}` : "se termine"}</span>
                            {cutoffAt && !cutOff && <span className="text-muted-foreground"> · nouvelles écoutes jusqu&apos;à {time(cutoffAt)}</span>}
                        </p>
                        <PermanencePresence inBoard/>
                        <SpectatePanel channelId={permanence.channelId} state={spectate} reload={reloadSpectate}/>
                        <Button size="sm" variant={shortHanded ? "default" : "outline"} onClick={() => void callReinforcement()} disabled={calling}
                                title={calls?.count ? `Renfort appelé ${calls.count} fois${calls.lastAt ? `, dernier à ${time(calls.lastAt)}` : ""}` : "Prévenir les bénévoles absents"}>
                            <Megaphone aria-hidden/>
                            {calling ? "Envoi…" : calls?.count ? `Renfort (${calls.count})` : "Renfort"}
                        </Button>
                        {cutOff ? null : paused
                            ? reception?.canResume && (
                                <Button size="sm" onClick={() => void setPaused(false)} disabled={switching}>
                                    <PlayCircle aria-hidden/> Reprendre les écoutes
                                </Button>
                            )
                            : reception?.canPause && (
                                <Button size="sm" variant="outline" onClick={() => void setPaused(true)} disabled={switching}
                                        title="Plus aucune nouvelle écoute pour le moment, la permanence continue">
                                    <PauseCircle aria-hidden/> Suspendre
                                </Button>
                            )}
                        <Button size="sm" variant="outline" onClick={startEditing}
                                title="Déplacer, redimensionner, ajouter ou retirer des widgets (ou maintenir le titre d'un widget)">
                            <LayoutGrid aria-hidden/> Disposition
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button size="icon" variant="ghost" className="size-8" aria-label="Autres actions de la permanence" disabled={switching}>
                                    <MoreHorizontal aria-hidden/>
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-64">
                                <DropdownMenuItem onSelect={() => setPresets(true)}><LayoutTemplate aria-hidden/> Modèles de disposition…</DropdownMenuItem>
                                <DropdownMenuSeparator/>
                                <DropdownMenuItem onSelect={() => void releaseRole()}><ShieldOff aria-hidden/> Quitter le rôle de référent·e</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => void leavePermanence()}><LogOut aria-hidden/> Quitter la permanence</DropdownMenuItem>
                                {reception?.canClose && (
                                    <>
                                        <DropdownMenuSeparator/>
                                        <DropdownMenuItem onSelect={() => void closePermanence()} className="text-destructive focus:text-destructive">
                                            <Power aria-hidden/> Fermer la permanence…
                                        </DropdownMenuItem>
                                    </>
                                )}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                    {cutOff && cutoffAt && (
                        <p role="status" className="flex items-start gap-2 rounded-md border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
                            <Clock className="mt-0.5 size-4 shrink-0" aria-hidden/>
                            <span>
                                <span className="font-medium">Nouvelles écoutes fermées à {time(cutoffAt)}</span>, avant la fin à {time(permanence.end)} :
                                le site et Discord n&apos;en ouvrent plus. Les écoutes en cours continuent.
                            </span>
                        </p>
                    )}
                    {paused && (
                        <p role="status" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                            <PauseCircle className="mt-0.5 size-4 shrink-0" aria-hidden/>
                            <span>
                                <span className="font-medium">Nouvelles écoutes suspendues.</span> Le site et Discord n&apos;en ouvrent plus ;
                                Discord affiche le message d&apos;information à la place du bouton. Les écoutes en cours continuent.
                            </span>
                        </p>
                    )}
                </div>}

                {editing && (
                    <EditBar screen={screenKind} columns={columns} minHeight={barHeight} onAdd={() => setGallery(true)} onPresets={() => setPresets(true)} demo={demo}
                             onDone={() => {
                                 setEditing(false);
                                 setDemoAt(null);
                             }}
                             onReset={() => change(() => defaultScreen())}/>
                )}
                <PresetPicker open={presets} onOpenChange={setPresets} screen={screenKind} columns={columns} current={presetOf(screen)} available={mayHave}
                              onApply={(id) => {
                                  const before = screen;
                                  change(s => applyPreset(s, id));
                                  toast.success(`Disposition « ${PRESETS.find(p => p.id === id)!.label} »`, {
                                      description: "À réarranger comme vous voulez.",
                                      action: {label: "Annuler", onClick: () => change(() => before)},
                                  });
                              }}/>
                <WidgetGallery open={gallery} onOpenChange={setGallery} shown={shownIds} available={mayHave}
                               onAdd={(id, size) => change(s => addTile(s, id, size))}
                               chatHidden={screen.chat.hidden} onShowChat={() => change(s => ({...s, chat: {...s.chat, hidden: false}}))}/>

                {/* The widgets, packed so no hole is left: as many columns as there is room for, rows of the same height.
                    Side by side with the chat: their own scrolling area (a little room around for the « − » of a widget arranged) */}
                <div className="xl:-mx-2 xl:-mt-2 xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:px-2 xl:pb-2 xl:pt-2">
                <div ref={gridRef} className="grid"
                     style={{gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridAutoRows: `minmax(${ROW_PX}px, auto)`, gap: GAP_PX, gridAutoFlow: "row dense"}}>
                    <DemoCandidates.Provider value={demoData?.candidates ?? null}>
                        <BoardConfirm.Provider value={demo ? null : confirm}>
                            <BoardDebrief.Provider value={demo ? null : requestDebrief}>
                                {tiles.map(renderTile)}
                            </BoardDebrief.Provider>
                        </BoardConfirm.Provider>
                    </DemoCandidates.Provider>
                    {tiles.length === 0 && (
                        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground" style={{gridColumn: "1 / -1", gridRow: "span 3"}}>
                            Aucun widget sur le tableau.
                            <Button size="sm" onClick={() => {
                                startEditing();
                                setGallery(true);
                            }}>Ajouter un widget</Button>
                        </div>
                    )}
                </div>
                </div>
            </div>

            {chatShown && sideBySide && (
                // The chat's edge: drag it (or arrows when focused) to make the chat wider or narrower
                <div role="separator" aria-orientation="vertical" aria-label="Largeur du Chat Permanence" tabIndex={0}
                     aria-valuenow={chatWidth} aria-valuemin={CHAT_MIN_PX} aria-valuemax={Math.max(CHAT_MIN_PX, rowWidth - BOARD_MIN_PX)}
                     title="Glisser pour changer la largeur du chat (double-clic : largeur par défaut)"
                     onPointerDown={startResize} onDoubleClick={() => resizeChat(null)}
                     onKeyDown={(e) => {
                         if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                             e.preventDefault();
                             resizeChat(chatWidth + (e.key === "ArrowLeft" ? 32 : -32));
                         }
                     }}
                     className="group hidden w-6 shrink-0 cursor-col-resize touch-none items-center justify-center outline-none xl:flex">
                    <span className="h-16 w-1 rounded-full bg-border transition-colors group-hover:bg-primary/60 group-focus-visible:bg-primary"/>
                </div>
            )}

            {/* The permanence's chat, live: to tell a volunteer an écoute is theirs (@name), to be told */}
            {chatShown && (
                <section aria-labelledby="board-chat" style={sideBySide ? {width: chatWidth} : undefined}
                         className={cn("relative flex h-[36rem] min-h-[420px] shrink-0 flex-col rounded-xl border bg-card xl:h-auto xl:min-h-0",
                             editing && "tile-jiggle")}>
                    {editing && (
                        <button type="button" onClick={() => change(s => ({...s, chat: {...s.chat, hidden: true}}))}
                                aria-label="Retirer le Chat Permanence du tableau" title="Retirer du tableau"
                                className="absolute -left-2 -top-2 z-10 flex size-6 items-center justify-center rounded-full border bg-background shadow-md hover:bg-destructive hover:text-white">
                            <Minus className="size-4" aria-hidden/>
                        </button>
                    )}
                    <header className="flex items-center gap-2 border-b px-3 py-2">
                        <h2 id="board-chat" className="sr-only">{direct ? `Message privé avec ${direct.name}` : "Chat Permanence"}</h2>
                        <div className="mr-auto flex min-w-0 items-center">
                            {demo ? (
                                <span className="flex min-w-0 items-center gap-2 px-1 text-sm font-semibold">
                                    <MessagesSquare className="size-4 shrink-0 text-muted-foreground" aria-hidden/>
                                    <span className="truncate">Chat Permanence</span>
                                </span>
                            ) : (
                                // The Chat Permanence, or a private conversation (« MP ») to write to a volunteer
                                <ChatSwitcher target={direct} onChange={setDirect}
                                              team={(presence.team?.present ?? []).map(p => ({id: p.id, name: p.name}))}/>
                            )}
                        </div>
                        {!demo && (
                            <>
                                {direct ? (
                                    <Button size="sm" variant="ghost" className="h-8 shrink-0 px-2 text-xs" onClick={() => setDirect(null)}
                                            title="Revenir au Chat Permanence">
                                        <MessagesSquare aria-hidden/> Permanence
                                    </Button>
                                ) : <PermanenceVoiceControls channelId={permanence.channelId} size="sm"/>}
                                <Button asChild size="icon" variant="ghost" className="size-8 shrink-0">
                                    <Link href={direct ? directPath(direct.channelId) : "/app/chat"}
                                          aria-label={direct ? `Ouvrir la conversation avec ${direct.name} en grand` : "Ouvrir le Chat Permanence en grand"} title="Ouvrir en grand">
                                        <Maximize2 aria-hidden/>
                                    </Link>
                                </Button>
                            </>
                        )}
                    </header>
                    <div className={cn("flex min-h-0 flex-1 overflow-hidden rounded-b-xl", editing && "pointer-events-none")} inert={editing || undefined}>
                        {demo ? (
                            <ul className="flex-1 space-y-4 overflow-hidden p-4">
                                {DEMO_CHAT.map(m => (
                                    <li key={m.minutesAgo} className="text-sm">
                                        <span className="font-medium">{m.name}</span>
                                        <span className="ml-2 text-xs text-muted-foreground">{time(new Date((demoAt ?? 0) - m.minutesAgo * 60_000).toISOString())}</span>
                                        <p>{m.content}</p>
                                    </li>
                                ))}
                            </ul>
                        ) : <BoardChat channelId={direct?.channelId ?? permanence.channelId}/>}
                    </div>
                </section>
            )}
        </div>
    );
}
