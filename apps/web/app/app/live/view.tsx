"use client";

import {useCallback, useEffect, useRef, useState} from "react";
import Link from "next/link";
import {
    AlertTriangle, Archive, ChevronDown, Clock, Ear, Hourglass, Megaphone, MessageSquareText, MessagesSquare, NotebookPen, PauseCircle,
    PhoneCall, PlayCircle, Power, ShieldCheck, UserCheck, UserRoundPlus,
} from "lucide-react";
import {toast} from "sonner";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Skeleton} from "@/components/ui/skeleton";
import {PermanencePresence} from "@/components/permanence-presence";
import {Chat} from "@/components/chat";
import {useFitToScreen} from "@/hooks/use-fit-to-screen";
import {
    BOARD_MIN_PX, CHAT_MIN_PX, chatWidthIn, columnsFor, MIN_COLUMN_PX, spanIn, type WidgetId,
} from "@/lib/live-layout";
import {LayoutEditor, useLiveLayout} from "./layout-editor";
import {SpectatePanel, useSpectate} from "@/components/spectate-panel";
import {LONG_CALL_MS} from "@/components/ticket-timers";
import {useSocket} from "@/context/Socket";
import {apiFetch} from "@/lib/api";
import {cn} from "@/lib/utils";

/**
 * "Suivi de permanence" (#338): the active manager runs the permanence from here, in the order a
 * manager looks at it:
 * 1. who is waiting for a volunteer, for how long, what they wrote, and the free volunteers to
 *    give the écoute to in one click;
 * 2. each volunteer in an écoute, with what needs a look first: the person waiting for an answer,
 *    a long écoute or call, an écoute gone quiet; the last messages a click away;
 * 3. beside it, who is free, the transmissions left to write, who is expected, today's figures.
 * 4. on the right, the permanence's chat, to write to the team without leaving the board (tell
 *    the volunteer an écoute was just given to them).
 * Kept current by the socket (an active manager follows every écoute: new écoutes, messages,
 * closings, assignments), so the board can stay open the whole permanence without refreshing;
 * the durations move every 15 seconds. A manager who is a listener today sees how to take the
 * role, not the écoutes (#334).
 */

type Present = {
    id: string;
    name: string;
    status: "available" | "in_ticket";
    ticket: { channelId: string; reference: string } | null;
};

type PresenceState = {
    permanence: { id: string; title: string; channelId: string; start: string; end: string } | null;
    me: { present: boolean; manager?: boolean; canManage?: boolean };
    managers?: { id: string; name: string }[];
    team: { present: Present[]; expected: { id: string; name: string }[] } | null;
    /** The reinforcement calls of this permanence (absent from an older server) */
    reinforcement?: { count: number; lastAt: string | null } | null;
};

/** GET /v1/permanence/board */
type BoardTicket = {
    id: number;
    reference: string;
    channelId: string;
    statusName: "waiting" | "started" | "closed" | string;
    source: string;
    createdAt: string;
    callStartedAt: string | null;
    volunteer: { id: string; name: string } | null;
    lastMessages: { id: number; at: string; author: "person" | "team" | "note"; name: string | null; content: string }[];
};

type Today = { volume: number; totalDuration: number };

/** GET /v1/permanence/reception: whether the running permanence takes new écoutes, and who may change it */
type Reception = {
    permanence: { id: string } | null;
    paused: boolean;
    /** When new écoutes stop on their own before the end (absent from an older server), and whether it has come */
    cutoffAt?: string | null;
    cutOff?: boolean;
    canPause: boolean;
    canResume: boolean;
    /** Absent from an older server */
    canClose?: boolean;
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

const time = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit"});
const since = (iso: string, now: number) => now - new Date(iso).getTime();

/** "45 min", "1 h 05", and past a day "5 j 4 h" */
function span(ms: number): string {
    const minutes = Math.max(0, Math.floor(ms / 60_000));
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours >= 24) return `${Math.floor(hours / 24)} j ${hours % 24} h`;
    const m = minutes % 60;
    return m ? `${Math.floor(minutes / 60)} h ${String(m).padStart(2, "0")}` : `${Math.floor(minutes / 60)} h`;
}

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

type Tone = "alert" | "warn" | "good" | undefined;
const TONE: Record<Exclude<Tone, undefined>, string> = {
    alert: "border-destructive/50 bg-destructive/10 text-destructive",
    warn: "border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300",
    good: "border-emerald-600/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
};

/** A figure in the header strip: "3 en attente" */
function Stat({value, label, tone}: { value: string; label: string; tone?: Tone }) {
    return (
        <div className={cn("flex items-baseline gap-1.5 rounded-md border px-3 py-1.5", tone ? TONE[tone] : "bg-background")}>
            <span className="text-lg font-semibold tabular-nums">{value}</span>
            <span className="text-sm">{label}</span>
        </div>
    );
}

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

/** The free volunteers who may take this écoute (present, not in an écoute, 30-day rule). */
function useCandidates(channelId: string, refreshKey: string, enabled = true) {
    const [list, setList] = useState<{ id: string; name: string }[] | null>(null);
    useEffect(() => {
        if (!enabled) return;
        let alive = true;
        apiFetch(`/v1/events/getAvailable?channelID=${encodeURIComponent(channelId)}`)
            .then((l: { id: string; name: string }[]) => alive && setList(Array.isArray(l) ? l : []), () => alive && setList([]));
        return () => {
            alive = false;
        };
    }, [channelId, refreshKey, enabled]);
    return list;
}

async function assignTicket(ticket: BoardTicket, volunteer: { id: string; name: string }) {
    try {
        const res = await apiFetch("/v1/tickets/assign", {method: "POST", body: JSON.stringify({ticketID: ticket.id, assignmentID: volunteer.id})});
        if (!res?.success) throw new Error(res?.error || "refused");
        toast.success(`Écoute n°${ticket.reference} attribuée à ${volunteer.name}`);
        return true;
    } catch (e) {
        const code = (e as Error).message;
        toast.error(code === "busy" ? `${volunteer.name} est déjà en écoute.`
            : code === "not_present" ? `${volunteer.name} n'est pas présent·e à la permanence.`
                : "L'écoute n'a pas été attribuée");
        return false;
    }
}

/** 1. A person waiting for a volunteer: how long, what they wrote, and who can take it, in one click. */
function WaitingTicket({ticket, now, refreshKey, onChanged, confirm}: {
    ticket: BoardTicket;
    now: number;
    refreshKey: string;
    onChanged: () => void;
    confirm: ReturnType<typeof useConfirm>[0];
}) {
    const candidates = useCandidates(ticket.channelId, refreshKey);
    const [busy, setBusy] = useState(false);
    const waited = since(ticket.createdAt, now);
    const assign = async (v: { id: string; name: string }) => {
        setBusy(true);
        if (await assignTicket(ticket, v)) onChanged();
        setBusy(false);
    };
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
        <article aria-label={`Écoute n°${ticket.reference} en attente`}
                 className={cn("rounded-lg border bg-card p-4", waited >= LONG_WAIT_MS ? "border-destructive/60" : "border-amber-500/50")}>
            <div className="flex flex-wrap items-center gap-2">
                <Link href={`/app/ticket/${ticket.channelId}`} className="font-semibold underline-offset-2 hover:underline">
                    Écoute n°{ticket.reference}
                </Link>
                <span className="text-xs text-muted-foreground">Arrivée à {time(ticket.createdAt)}</span>
                <Chip icon={Hourglass} tone={waited >= LONG_WAIT_MS ? "alert" : "warn"}>Attend depuis <strong className="tabular-nums">{span(waited)}</strong></Chip>
                {ticket.volunteer && <Chip icon={Ear}>Proposée à {ticket.volunteer.name}</Chip>}
            </div>
            <Messages messages={ticket.lastMessages} className="mt-3"/>
            <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground">Attribuer à :</span>
                {candidates === null
                    ? <Skeleton className="h-8 w-32"/>
                    : candidates.length === 0
                        ? <span className="text-sm text-muted-foreground">personne n&apos;est libre pour cette écoute.</span>
                        : candidates.map(v => (
                            <Button key={v.id} size="sm" disabled={busy} onClick={() => void assign(v)}>
                                <UserCheck aria-hidden/> {v.name}
                            </Button>
                        ))}
                <span className="flex-1"/>
                <Button asChild variant="ghost" size="sm">
                    <Link href={`/app/ticket/${ticket.channelId}`}><MessageSquareText aria-hidden/> Ouvrir</Link>
                </Button>
                {!ticket.volunteer && (
                    <Button variant="ghost" size="sm" onClick={() => void archive()}><Archive aria-hidden/> Archiver</Button>
                )}
            </div>
        </article>
    );
}

/** Handing an écoute in progress to someone else: the free volunteers allowed to take it. */
function ReassignButton({ticket, refreshKey, onAssigned}: { ticket: BoardTicket; refreshKey: string; onAssigned: () => void }) {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    // Asked only when the list is opened
    const candidates = useCandidates(ticket.channelId, refreshKey, open);
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button size="sm" variant="ghost"><UserRoundPlus aria-hidden/> Réattribuer</Button>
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
                                        if (await assignTicket(ticket, v)) {
                                            setOpen(false);
                                            onAssigned();
                                        }
                                        setBusy(false);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent disabled:opacity-50">
                                <UserCheck className="size-4 text-emerald-600" aria-hidden/> {v.name}
                            </button>
                        ))}
            </PopoverContent>
        </Popover>
    );
}

/**
 * 2. A volunteer in an écoute, as one row: who and which écoute, the last message, then the
 * durations, the one thing to look at, and the actions. The last messages open below.
 */
function VolunteerRow({name, ticket, now, refreshKey, onChanged}: {
    name: string;
    ticket: BoardTicket;
    now: number;
    refreshKey: string;
    onChanged: () => void;
}) {
    const [open, setOpen] = useState(false);
    const call = ticket.callStartedAt ? since(ticket.callStartedAt, now) : null;
    const opened = since(ticket.createdAt, now);
    const flag = signal(ticket, now);
    const level = severity(flag);
    const last = ticket.lastMessages.at(-1);

    return (
        <li aria-label={`${name}, écoute n°${ticket.reference}`}
            className={cn("border-l-4 px-4 py-3", level === 2 ? "border-l-destructive" : level === 1 ? "border-l-amber-500" : "border-l-transparent")}>
            {/* Who, which écoute, how long, what to look at, and the actions */}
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
                    <Button asChild size="sm" variant="outline">
                        <Link href={`/app/ticket/${ticket.channelId}`}><MessageSquareText aria-hidden/> Ouvrir</Link>
                    </Button>
                </div>
            </div>

            {/* The last message; the last few open below */}
            {last ? (
                <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
                        title={open ? "Replier les messages" : "Voir les derniers messages"}
                        className="mt-1.5 flex w-full items-center gap-1.5 rounded-md px-1 py-1 text-left text-sm hover:bg-muted">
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
            ) : <p className="mt-1.5 px-1 text-sm text-muted-foreground">Aucun message pour l&apos;instant</p>}
            {open && <Messages messages={ticket.lastMessages} className="ml-3 mt-2"/>}
        </li>
    );
}

function Side({title, count, description, children}: { title: string; count?: number; description?: string; children: React.ReactNode }) {
    return (
        <Card className="gap-3 py-4">
            <CardHeader className="px-4">
                <CardTitle className="text-base">{title}{count !== undefined && <span className="text-muted-foreground"> ({count})</span>}</CardTitle>
                {description && <CardDescription>{description}</CardDescription>}
            </CardHeader>
            <CardContent className="px-4">{children}</CardContent>
        </Card>
    );
}

export function LiveView({mayStats}: { mayStats: boolean }) {
    const {socket} = useSocket();
    const [presence, setPresence] = useState<PresenceState | null>(null);
    const [tickets, setTickets] = useState<BoardTicket[]>([]);
    const {state: spectate, reload: reloadSpectate} = useSpectate();
    const [today, setToday] = useState<Today | null>(null);
    const [now, setNow] = useState(() => Date.now());
    const [calling, setCalling] = useState(false);
    const [reception, setReception] = useState<Reception | null>(null);
    const [switching, setSwitching] = useState(false);
    const [confirm, confirmDialog] = useConfirm();
    // The referent's own layout (widgets, their size and order, the chat's width), saved on their account
    const {layout, update: setLayout, ready: layoutReady} = useLiveLayout();
    const board = !!presence?.permanence && !!presence.me?.manager && layoutReady;
    // The permanence's chat fills the height left on the screen, beside the board
    const chatRef = useRef<HTMLElement>(null);
    useFitToScreen(chatRef, {min: 420, ready: board && !layout.chat.hidden});
    // The room there is: the row (board and chat), the widgets' grid; side by side from 1280 px
    const rowRef = useRef<HTMLDivElement>(null);
    const gridRef = useRef<HTMLDivElement>(null);
    const [rowWidth, setRowWidth] = useState(0);
    const [gridWidth, setGridWidth] = useState(0);
    const [sideBySide, setSideBySide] = useState(false);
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
    }, [board, layout.chat.hidden]);

    const load = useCallback(() => Promise.all([
        apiFetch("/v1/permanence/presence").then(setPresence, () => undefined),
        apiFetch("/v1/permanence/reception").then(setReception, () => undefined),
        // The active managers only: anyone else gets nothing (#333)
        apiFetch("/v1/permanence/board").then(res => setTickets(res?.tickets ?? []), () => setTickets([])),
    ]), []);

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

    if (!presence || !layoutReady) {
        return (
            <div className="space-y-4">
                <Skeleton className="h-12"/>
                <div className="grid gap-4 lg:grid-cols-3"><Skeleton className="h-64 lg:col-span-2"/><Skeleton className="h-64"/></div>
            </div>
        );
    }

    const {permanence, team} = presence;
    if (!permanence) {
        return (
            <Card>
                <CardHeader>
                    <CardTitle>Aucune permanence en cours</CardTitle>
                    <CardDescription>Le tableau de bord se remplit pendant les permanences.</CardDescription>
                </CardHeader>
            </Card>
        );
    }

    if (!presence.me?.manager) {
        const managers = presence.managers ?? [];
        return (
            <Card>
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
                <CardContent><PermanencePresence/></CardContent>
            </Card>
        );
    }

    const waiting = tickets.filter(t => t.statusName === "waiting").sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const started = tickets.filter(t => t.statusName === "started");
    const closed = tickets.filter(t => t.statusName === "closed").sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const longest = waiting.length ? since(waiting[0].createdAt, now) : 0;
    const available = team?.present.filter(p => p.status === "available") ?? [];
    const remaining = new Date(permanence.end).getTime() - now;
    // The free volunteers' list changes who may take an écoute: re-asked when it changes
    const refreshKey = available.map(p => p.id).join(",");

    // Volunteers in an écoute, the ones needing a look first, then the longest open
    const inProgress = started
        .map(t => ({ticket: t, name: t.volunteer?.name ?? "Bénévole", level: severity(signal(t, now))}))
        .sort((a, b) => b.level - a.level || a.ticket.createdAt.localeCompare(b.ticket.createdAt));
    const needLook = inProgress.filter(x => x.level > 0).length;

    const calls = presence.reinforcement ?? null;
    const callReinforcement = async () => {
        const already = calls && calls.count > 0
            ? `Déjà ${calls.count} appel${calls.count > 1 ? "s" : ""} à renfort pendant cette permanence${calls.lastAt ? ` (le dernier à ${time(calls.lastAt)})` : ""}. `
            : "";
        const ok = await confirm({
            title: "Appeler du renfort ?",
            description: `${already}${waiting.length ? `${waiting.length} écoute${waiting.length > 1 ? "s attendent" : " attend"}, ` : ""}${available.length} bénévole${available.length > 1 ? "s" : ""} disponible${available.length > 1 ? "s" : ""}. Les bénévoles qui ne sont pas à la permanence recevront une notification sur leur téléphone leur demandant de la rejoindre.`,
            action: "Appeler",
        });
        if (!ok) return;
        setCalling(true);
        try {
            const res = await apiFetch("/v1/permanence/reinforcement", {method: "POST", body: "{}"});
            void load();
            toast.success(res.sent === 0
                ? "Appel envoyé, mais personne n'a pu être prévenu : les bénévoles absents ont désactivé ou mis en pause les appels, ou n'ont pas l'application."
                : `${res.sent} bénévole${res.sent > 1 ? "s ont" : " a"} reçu l'appel.`);
        } catch (e) {
            const code = (e as Error).message;
            toast.error(code === "too_soon"
                ? "Un appel vient d'être envoyé pour cette permanence : le suivant sera possible dans quelques minutes."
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
    const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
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
            description: `Elle devait se terminer à ${time(permanence.end)}. Elle se termine maintenant : plus aucune nouvelle écoute, sur le site comme sur Discord, jusqu'à la prochaine permanence. ${started.length ? `${plural(started.length, "écoute en cours continue", "écoutes en cours continuent")} jusqu'à leur fin` : "Les écoutes en cours continuent"}${waiting.length ? ` ; ${plural(waiting.length, "écoute en attente reste", "écoutes en attente restent")} à attribuer, comme après chaque permanence` : ""}. Sur Discord, le message d'information est affiché jusqu'à ${time(permanence.end)}. Cela ne peut pas être annulé.`,
            action: "Fermer la permanence",
            destructive: true,
        });
        if (!ok) return;
        setSwitching(true);
        try {
            await apiFetch("/v1/permanence/close", {method: "POST", body: JSON.stringify({eventId: permanence.id})});
            toast.success("La permanence est fermée");
            void load();
        } catch (e) {
            toast.error((e as Error).message === "no_permanence" ? "La permanence n'est plus en cours." : "La permanence n'a pas pu être fermée.");
        } finally {
            setSwitching(false);
        }
    };

    const columns = columnsFor(gridWidth || MIN_COLUMN_PX);
    const chatShown = !layout.chat.hidden;
    const chatWidth = chatWidthIn(layout.chat.width, rowWidth);
    // Dragging the chat's edge (or the arrow keys on it) sets its width; a double click, the default
    const resizeChat = (width: number | null) => setLayout(l => ({...l, chat: {...l.chat, width: width === null ? null : chatWidthIn(width, rowWidth)}}));
    const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
        const row = rowRef.current;
        if (!row || e.button !== 0) return;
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

    const widgets: Record<WidgetId, React.ReactNode> = {
        // 1. Waiting for a volunteer
        waiting: (
            <section aria-labelledby="board-waiting" className="space-y-3">
                <h2 id="board-waiting" className="text-lg font-semibold">
                    À attribuer {waiting.length > 0 && <Badge variant="destructive" className="ml-1 align-middle">{waiting.length}</Badge>}
                </h2>
                {waiting.length === 0
                    ? <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Personne n&apos;attend : toutes les écoutes ont un·e bénévole.</p>
                    : waiting.map(t => <WaitingTicket key={t.id} ticket={t} now={now} refreshKey={refreshKey} onChanged={() => void load()} confirm={confirm}/>)}
            </section>
        ),
        // 2. The volunteers in an écoute
        listening: (
            <section aria-labelledby="board-listening" className="space-y-3">
                <h2 id="board-listening" className="text-lg font-semibold">En écoute <span className="text-muted-foreground">({started.length})</span></h2>
                {inProgress.length === 0
                    ? <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Aucune écoute en cours.</p>
                    : (
                        <ul className="divide-y overflow-hidden rounded-lg border bg-card">
                            {inProgress.map(({ticket, name}) => (
                                <VolunteerRow key={ticket.id} name={name} ticket={ticket} now={now} refreshKey={refreshKey} onChanged={() => void load()}/>
                            ))}
                        </ul>
                    )}
            </section>
        ),
        // 3. The team, the transmissions, the day
        free: (
            <Side title="Libres" count={available.length}>
                {available.length === 0
                    ? <p className="text-sm text-muted-foreground">{team?.present.length ? "Toute l'équipe présente est en écoute." : "Personne n'a encore rejoint la permanence."}</p>
                    : (
                        <ul className="space-y-1">
                            {available.map(p => (
                                <li key={p.id} className="flex items-center gap-2 py-1 text-sm">
                                    <UserCheck className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden/> {p.name}
                                </li>
                            ))}
                        </ul>
                    )}
            </Side>
        ),
        transmissions: closed.length > 0 && (
            <Side title="Transmissions à rédiger" count={closed.length} description="Écoutes terminées, en attente de leur transmission.">
                <ul className="space-y-1">
                    {closed.map(t => (
                        <li key={t.id}>
                            <Link href={`/app/ticket/${t.channelId}`} className="flex items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-accent">
                                <NotebookPen className="size-4 shrink-0 text-sky-700 dark:text-sky-400" aria-hidden/>
                                <span className="flex-1 truncate">{t.volunteer?.name ?? "Bénévole"}</span>
                                <span className="text-xs text-muted-foreground tabular-nums">n°{t.reference}</span>
                            </Link>
                        </li>
                    ))}
                </ul>
            </Side>
        ),
        expected: team && team.expected.length > 0 && (
            <Side title="Attendus" count={team.expected.length} description="Inscrits, pas encore arrivés.">
                <ul className="space-y-1">
                    {team.expected.map(p => (
                        <li key={p.id} className="flex items-center gap-2 py-1 text-sm text-muted-foreground">
                            <Clock className="size-4" aria-hidden/> {p.name}
                        </li>
                    ))}
                </ul>
            </Side>
        ),
        today: today && (
            <Side title="Aujourd'hui">
                <div className="grid grid-cols-2 gap-3">
                    <div><div className="text-xl font-semibold tabular-nums">{today.volume}</div><div className="text-sm text-muted-foreground">écoutes</div></div>
                    <div><div className="text-xl font-semibold tabular-nums">{span(today.totalDuration * 1000)}</div><div className="text-sm text-muted-foreground">durée totale</div></div>
                </div>
            </Side>
        ),
    };
    const shownWidgets = layout.order.filter(id => !layout.hidden.includes(id) && widgets[id]);

    return (
        <div ref={rowRef} className="flex flex-col gap-6 xl:flex-row xl:items-start xl:gap-0">
        <div className="min-w-0 flex-1 space-y-6">
            {confirmDialog}

            {/* The state of the permanence in one line, and its actions */}
            <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium">
                        {permanence.title} · {time(permanence.start)} – {time(permanence.end)}
                        <span className="text-muted-foreground"> · {remaining > 0 ? `fin dans ${span(remaining)}` : "se termine"}</span>
                        {cutoffAt && !cutOff && <span className="text-muted-foreground"> · nouvelles écoutes jusqu&apos;à {time(cutoffAt)}</span>}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                        <SpectatePanel channelId={permanence.channelId} state={spectate} reload={reloadSpectate}/>
                        <PermanencePresence/>
                        <Button size="sm" variant={shortHanded ? "default" : "outline"} onClick={() => void callReinforcement()} disabled={calling}
                                title={calls?.count ? `Renfort appelé ${calls.count} fois${calls.lastAt ? `, dernier à ${time(calls.lastAt)}` : ""}` : undefined}>
                            <Megaphone aria-hidden/>
                            {calling ? "Envoi…" : calls?.count ? `Renfort (${calls.count})` : "Appeler du renfort"}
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
                                    <PauseCircle aria-hidden/> Suspendre les écoutes
                                </Button>
                            )}
                        {reception?.canClose && (
                            <Button size="sm" variant="outline" onClick={() => void closePermanence()} disabled={switching}
                                    className="text-red-700 hover:text-red-700 dark:text-red-400" title={`Terminer la permanence avant ${time(permanence.end)}`}>
                                <Power aria-hidden/> Fermer la permanence
                            </Button>
                        )}
                        <LayoutEditor layout={layout} onChange={setLayout} columns={columns}/>
                    </div>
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
                <div className="flex flex-wrap gap-2">
                    <Stat value={String(waiting.length)} label="en attente" tone={waiting.length ? (longest >= LONG_WAIT_MS ? "alert" : "warn") : undefined}/>
                    {waiting.length > 0 && <Stat value={span(longest)} label="attente la plus longue" tone={longest >= LONG_WAIT_MS ? "alert" : undefined}/>}
                    <Stat value={String(available.length)} label={available.length > 1 ? "libres" : "libre"} tone={available.length ? "good" : waiting.length ? "alert" : undefined}/>
                    <Stat value={String(started.length)} label="en écoute"/>
                    {needLook > 0 && <Stat value={String(needLook)} label="à surveiller" tone="warn"/>}
                    {closed.length > 0 && <Stat value={String(closed.length)} label={closed.length > 1 ? "transmissions à rédiger" : "transmission à rédiger"}/>}
                </div>
            </div>

            {/* The widgets the referent chose, in their order, as wide as they set (within the columns there are room for) */}
            <div ref={gridRef} className="grid items-start gap-6" style={{gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridAutoFlow: "row dense"}}>
                {shownWidgets.map(id => (
                    <div key={id} className="min-w-0" style={{gridColumn: `span ${spanIn(layout.spans[id], columns)}`}}>
                        {widgets[id]}
                    </div>
                ))}
                {shownWidgets.length === 0 && (
                    <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground" style={{gridColumn: "1 / -1"}}>
                        Aucun widget affiché : « Personnaliser » pour en choisir.
                    </p>
                )}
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
                     className="group sticky top-4 hidden h-[var(--fit-height,40rem)] w-6 shrink-0 cursor-col-resize touch-none items-center justify-center outline-none xl:flex">
                    <span className="h-16 w-1 rounded-full bg-border transition-colors group-hover:bg-primary/60 group-focus-visible:bg-primary"/>
                </div>
            )}

            {/* 4. The permanence's chat, live: to tell a volunteer an écoute is theirs (@name), to be told */}
            {chatShown && (
            <section ref={chatRef} aria-labelledby="board-chat" style={sideBySide ? {width: chatWidth} : undefined}
                     className="flex h-[var(--fit-height,40rem)] min-h-[420px] shrink-0 flex-col overflow-hidden rounded-lg border bg-card xl:sticky xl:top-4">
                <header className="flex items-center justify-between gap-2 border-b px-4 py-2.5">
                    <h2 id="board-chat" className="flex items-center gap-2 font-semibold">
                        <MessagesSquare className="size-4 text-muted-foreground" aria-hidden/> Chat Permanence
                    </h2>
                    <Link href="/app/chat" className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                        Ouvrir en grand
                    </Link>
                </header>
                <div className="flex min-h-0 flex-1">
                    <Chat key={permanence.channelId} channelID={permanence.channelId} statusID={0} compact/>
                </div>
            </section>
            )}
        </div>
    );
}
