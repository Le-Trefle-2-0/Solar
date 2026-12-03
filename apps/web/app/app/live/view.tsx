"use client";

import {useCallback, useEffect, useState} from "react";
import Link from "next/link";
import {Archive, Clock, Ear, Megaphone, MessageSquareText, NotebookPen, ShieldCheck, UserCheck, UserRoundPlus} from "lucide-react";
import {toast} from "sonner";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Skeleton} from "@/components/ui/skeleton";
import {PermanencePresence} from "@/components/permanence-presence";
import {SpectatePanel, useSpectate} from "@/components/spectate-panel";
import {TicketTimers} from "@/components/ticket-timers";
import {useSocket} from "@/context/Socket";
import {apiFetch} from "@/lib/api";
import {cn} from "@/lib/utils";

/**
 * "Suivi de permanence" (#338): the active manager runs the permanence from here. Every open
 * écoute with how long it has been open and how long its call has lasted (#336), its last
 * messages to read at a glance, new écoutes assigned in place, and the other actions of the
 * permanence: the team and the manager's role (#334), trainees asking to observe (#335),
 * reinforcement, an écoute nobody took archived. Who is free, listening or expected, and today's
 * figures for those who may see the statistics. Kept current by the socket; the durations move
 * every 15 seconds. A manager who is a listener today sees how to take the role, not the écoutes.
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

const TICK_MS = 15_000;
const LONG_WAIT_MS = 10 * 60_000;

const time = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit"});

/** "45 min", "1 h 05" */
function span(ms: number): string {
    const minutes = Math.max(0, Math.round(ms / 60_000));
    if (minutes < 60) return `${minutes} min`;
    const m = minutes % 60;
    return m ? `${Math.floor(minutes / 60)} h ${String(m).padStart(2, "0")}` : `${Math.floor(minutes / 60)} h`;
}

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function Figure({value, label, tone}: { value: string; label: string; tone?: "alert" | "good" }) {
    return (
        <Card className="gap-1 py-4">
            <CardContent className="px-5">
                <div className={cn("text-3xl font-semibold tabular-nums",
                    tone === "alert" && "text-destructive",
                    tone === "good" && "text-emerald-600 dark:text-emerald-400")}>{value}</div>
                <div className="text-sm text-muted-foreground">{label}</div>
            </CardContent>
        </Card>
    );
}

function Person({icon: Icon, name, detail, href, className}: {
    icon: typeof Clock;
    name: string;
    detail?: string;
    href?: string;
    className?: string;
}) {
    const body = (
        <>
            <Icon className={cn("size-4 shrink-0", className)} aria-hidden="true"/>
            <span className="flex-1 truncate">{name}</span>
            {detail && <span className="text-sm text-muted-foreground tabular-nums">{detail}</span>}
        </>
    );
    return href
        ? <Link href={href} className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-accent">{body}</Link>
        : <div className="flex items-center gap-3 px-2 py-2">{body}</div>;
}

/** New écoutes first, then those in progress, then those waiting for their transmission. */
const ORDER: Record<string, number> = {waiting: 0, started: 1, closed: 2};

const STATUS: Record<string, { label: string; className: string }> = {
    waiting: {label: "En attente", className: "border-destructive/50 text-destructive"},
    started: {label: "En cours", className: "border-primary/50 text-primary"},
    closed: {label: "Transmission à rédiger", className: "border-sky-600/50 text-sky-700 dark:text-sky-400"},
};

/** An open écoute on the board: who, how long, the last messages, and what the manager can do. */
function OpenTicket({ticket, now, onChanged, confirm}: {
    ticket: BoardTicket;
    now: number;
    onChanged: () => void;
    confirm: ReturnType<typeof useConfirm>[0];
}) {
    const status = STATUS[ticket.statusName] ?? {label: ticket.statusName, className: ""};
    const waitingFor = now - new Date(ticket.createdAt).getTime();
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
        <article className={cn("rounded-lg border p-3", ticket.statusName === "waiting" && waitingFor > LONG_WAIT_MS && "border-destructive/60")}
                 aria-label={`Écoute n°${ticket.reference}`}>
            <div className="flex flex-wrap items-center gap-2">
                <Link href={`/app/ticket/${ticket.channelId}`} className="font-medium underline-offset-2 hover:underline">
                    Écoute n°{ticket.reference}
                </Link>
                <Badge variant="outline" className={status.className}>{status.label}</Badge>
                <span className="text-xs text-muted-foreground">{ticket.source === "discord" ? "Discord" : "Site"}</span>
                {ticket.volunteer && (
                    <span className="flex items-center gap-1 text-sm text-muted-foreground">
                        {ticket.statusName === "closed" ? <NotebookPen className="size-3.5" aria-hidden/> : <Ear className="size-3.5" aria-hidden/>}
                        {ticket.volunteer.name}
                    </span>
                )}
            </div>
            <TicketTimers className="mt-2" openedAt={ticket.createdAt} callStartedAt={ticket.callStartedAt}/>
            {ticket.lastMessages.length > 0 && (
                <ol className="mt-2 space-y-1 border-l-2 pl-3 text-sm" aria-label="Derniers messages">
                    {ticket.lastMessages.map(m => (
                        <li key={m.id} className={cn("break-words", m.author === "note" && "italic text-muted-foreground")}>
                            <span className="font-medium">
                                {m.author === "person" ? "Personne écoutée" : m.author === "note" ? "Note de l'équipe" : m.name ?? "Bénévole"}
                            </span>
                            <span className="text-xs text-muted-foreground"> · {time(m.at)}</span>
                            <span className="block text-foreground/90">{m.content}</span>
                        </li>
                    ))}
                </ol>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
                <Button asChild variant="outline" size="sm">
                    <Link href={`/app/ticket/${ticket.channelId}`}><MessageSquareText aria-hidden/> Ouvrir</Link>
                </Button>
                {(ticket.statusName === "waiting" || ticket.statusName === "started") && (
                    <AssignButton ticket={ticket} onAssigned={onChanged}/>
                )}
                {ticket.statusName === "waiting" && !ticket.volunteer && (
                    <Button variant="ghost" size="sm" onClick={() => void archive()}><Archive aria-hidden/> Archiver</Button>
                )}
            </div>
        </article>
    );
}

/** Assigning in place: the volunteers present, free, and allowed to take this person (30-day rule). */
function AssignButton({ticket, onAssigned}: { ticket: BoardTicket; onAssigned: () => void }) {
    const [open, setOpen] = useState(false);
    const [volunteers, setVolunteers] = useState<{ id: string; name: string }[] | null>(null);
    const [busy, setBusy] = useState(false);

    const load = () => {
        setVolunteers(null);
        apiFetch(`/v1/events/getAvailable?channelID=${encodeURIComponent(ticket.channelId)}`)
            .then((list: { id: string; name: string }[]) => setVolunteers(Array.isArray(list) ? list : []), () => setVolunteers([]));
    };

    const assign = async (volunteer: { id: string; name: string }) => {
        setBusy(true);
        try {
            const res = await apiFetch("/v1/tickets/assign", {method: "POST", body: JSON.stringify({ticketID: ticket.id, assignmentID: volunteer.id})});
            if (!res?.success) throw new Error(res?.error || "refused");
            toast.success(`Écoute n°${ticket.reference} attribuée à ${volunteer.name}`);
            setOpen(false);
            onAssigned();
        } catch (e) {
            const code = (e as Error).message;
            toast.error(code === "busy" ? `${volunteer.name} est déjà en écoute.`
                : code === "not_present" ? `${volunteer.name} n'est pas présent·e à la permanence.`
                    : "L'écoute n'a pas été attribuée");
        } finally {
            setBusy(false);
        }
    };

    return (
        <Popover open={open} onOpenChange={(next) => {
            setOpen(next);
            if (next) load();
        }}>
            <PopoverTrigger asChild>
                <Button size="sm" variant={ticket.statusName === "waiting" ? "default" : "outline"}>
                    <UserRoundPlus aria-hidden/> {ticket.volunteer ? "Réattribuer" : "Attribuer"}
                </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 p-1">
                <p className="px-2 py-1.5 text-xs text-muted-foreground">Bénévoles présents et libres</p>
                {volunteers === null
                    ? <Skeleton className="m-2 h-6"/>
                    : volunteers.length === 0
                        ? <p className="px-2 py-2 text-sm text-muted-foreground">Personne n&apos;est libre pour cette écoute.</p>
                        : volunteers.map(v => (
                            <button key={v.id} type="button" disabled={busy} onClick={() => void assign(v)}
                                    className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent disabled:opacity-50">
                                <UserCheck className="size-4 text-emerald-600" aria-hidden/> {v.name}
                            </button>
                        ))}
            </PopoverContent>
        </Popover>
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
    const [confirm, confirmDialog] = useConfirm();

    const load = useCallback(() => Promise.all([
        apiFetch("/v1/permanence/presence").then(setPresence, () => undefined),
        // The active managers only: anyone else gets nothing (#333)
        apiFetch("/v1/permanence/board").then(res => setTickets(res?.tickets ?? []), () => setTickets([])),
    ]), []);

    useEffect(() => {
        const first = setTimeout(() => void load(), 0);
        const tick = setInterval(() => setNow(Date.now()), TICK_MS);
        // The permanence may start or end while the page is open
        const refresh = setInterval(() => void load(), 60_000);
        const onChange = () => void load();
        // A message in an écoute updates its last messages, at most every few seconds
        let pending: ReturnType<typeof setTimeout> | null = null;
        const onMessage = () => {
            if (pending) return;
            pending = setTimeout(() => {
                pending = null;
                void load();
            }, 3000);
        };
        socket?.on("presenceUpdate", onChange);
        socket?.on("updateRequest", onChange);
        socket?.on("permissionsUpdate", onChange);
        socket?.on("ticketVoice", onChange);
        socket?.on("message", onMessage);
        return () => {
            clearTimeout(first);
            clearInterval(tick);
            clearInterval(refresh);
            if (pending) clearTimeout(pending);
            socket?.off("presenceUpdate", onChange);
            socket?.off("updateRequest", onChange);
            socket?.off("permissionsUpdate", onChange);
            socket?.off("ticketVoice", onChange);
            socket?.off("message", onMessage);
        };
    }, [socket, load]);

    useEffect(() => {
        if (!mayStats) return;
        const start = new Date();
        apiFetch(`/v1/admin/stats?start=${isoDay(start)}&end=${encodeURIComponent(start.toISOString())}&interval=day`)
            .then((res: Today) => setToday({volume: res.volume, totalDuration: res.totalDuration}), () => undefined);
    }, [mayStats]);

    if (!presence) {
        return <div className="grid gap-4 md:grid-cols-4">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-24"/>)}</div>;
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
                    <CardTitle className="flex items-center gap-2"><ShieldCheck className="size-5" aria-hidden/> Réservé au responsable de la permanence</CardTitle>
                    <CardDescription>
                        {managers.length
                            ? `${managers.map(m => m.name).join(" et ")} ${managers.length > 1 ? "tiennent" : "tient"} la permanence. Vous y êtes comme écoutant·e.`
                            : "Personne ne tient le rôle de responsable : les nouvelles écoutes attendent."}
                        {" "}Le suivi des écoutes est pour le responsable actif ; présent·e à la permanence, vous pouvez prendre le rôle.
                    </CardDescription>
                </CardHeader>
                <CardContent><PermanencePresence/></CardContent>
            </Card>
        );
    }

    const waiting = tickets.filter(t => t.statusName === "waiting");
    const waits = waiting.map(t => now - new Date(t.createdAt).getTime());
    const longest = waits.length ? Math.max(...waits) : 0;
    const average = waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : 0;
    const inProgress = tickets.filter(t => t.statusName === "started").length;
    const available = team?.present.filter(p => p.status === "available") ?? [];
    const listening = team?.present.filter(p => p.status === "in_ticket") ?? [];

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

    return (
        <div className="space-y-6">
            {confirmDialog}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-2">
                    <p className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
                        {permanence.title} · {time(permanence.start)} – {time(permanence.end)}
                    </p>
                    {/* The team and the manager's role; trainees asking to observe */}
                    <div className="flex flex-wrap items-center gap-2">
                        <PermanencePresence/>
                        <SpectatePanel channelId={permanence.channelId} state={spectate} reload={reloadSpectate}/>
                    </div>
                </div>
                <div className="flex flex-col items-end gap-1">
                    <Button variant={available.length === 0 ? "default" : "outline"} onClick={() => void callReinforcement()} disabled={calling}>
                        <Megaphone aria-hidden="true"/>
                        {calling ? "Envoi…" : "Appeler du renfort"}
                    </Button>
                    {calls && (
                        <span className="text-xs text-muted-foreground">
                            {calls.count === 0
                                ? "Aucun appel à renfort pendant cette permanence"
                                : `Renfort appelé ${calls.count} fois pendant cette permanence${calls.lastAt ? ` (dernier à ${time(calls.lastAt)})` : ""}`}
                        </span>
                    )}
                </div>
            </div>

            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <Figure value={String(waiting.length)} label="en attente" tone={waiting.length ? "alert" : undefined}/>
                <Figure value={waits.length ? span(longest) : "—"} label="attente la plus longue" tone={longest > LONG_WAIT_MS ? "alert" : undefined}/>
                <Figure value={String(available.length)} label={available.length > 1 ? "disponibles" : "disponible"} tone={available.length ? "good" : undefined}/>
                <Figure value={String(inProgress)} label="écoutes en cours"/>
            </div>
            {waits.length > 1 && <p className="-mt-3 text-sm text-muted-foreground">Attente moyenne : {span(average)}</p>}

            <div className="grid gap-6 lg:grid-cols-2">
                <div className="space-y-6">
                    <Card>
                        <CardHeader>
                            <CardTitle>Écoutes ouvertes ({tickets.length})</CardTitle>
                            <CardDescription>Les nouvelles en premier, puis les écoutes en cours et celles qui attendent leur transmission.</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            {tickets.length === 0
                                ? <p className="text-sm text-muted-foreground">Aucune écoute ouverte.</p>
                                : [...tickets]
                                    .sort((a, b) => ORDER[a.statusName] - ORDER[b.statusName] || a.createdAt.localeCompare(b.createdAt))
                                    .map(t => <OpenTicket key={t.id} ticket={t} now={now} onChanged={() => void load()} confirm={confirm}/>)}
                        </CardContent>
                    </Card>
                    {today && (
                        <Card>
                            <CardHeader><CardTitle>Aujourd&apos;hui</CardTitle></CardHeader>
                            <CardContent className="grid grid-cols-2 gap-4">
                                <div><div className="text-2xl font-semibold tabular-nums">{today.volume}</div><div className="text-sm text-muted-foreground">écoutes</div></div>
                                <div><div className="text-2xl font-semibold tabular-nums">{span(today.totalDuration * 1000)}</div><div className="text-sm text-muted-foreground">durée totale</div></div>
                            </CardContent>
                        </Card>
                    )}
                </div>

                <div className="space-y-6">
                    <Card>
                        <CardHeader><CardTitle>Disponibles ({available.length})</CardTitle></CardHeader>
                        <CardContent className="space-y-1">
                            {available.length === 0
                                ? <p className="text-sm text-muted-foreground">{team?.present.length ? "Toute l'équipe présente est en écoute." : "Personne n'a encore rejoint la permanence."}</p>
                                : available.map(p => <Person key={p.id} icon={UserCheck} className="text-emerald-600 dark:text-emerald-400" name={p.name}/>)}
                        </CardContent>
                    </Card>
                    {listening.length > 0 && (
                        <Card>
                            <CardHeader><CardTitle>En écoute ({listening.length})</CardTitle></CardHeader>
                            <CardContent className="space-y-1">
                                {listening.map(p => (
                                    <Person key={p.id} icon={Ear} className="text-primary" name={p.name}
                                            detail={p.ticket ? `n°${p.ticket.reference}` : undefined}
                                            href={p.ticket ? `/app/ticket/${p.ticket.channelId}` : undefined}/>
                                ))}
                            </CardContent>
                        </Card>
                    )}
                    {team && team.expected.length > 0 && (
                        <Card>
                            <CardHeader>
                                <CardTitle>Attendus ({team.expected.length})</CardTitle>
                                <CardDescription>Inscrits à la permanence, pas encore arrivés.</CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-1">
                                {team.expected.map(p => <Person key={p.id} icon={Clock} className="text-muted-foreground" name={p.name}/>)}
                            </CardContent>
                        </Card>
                    )}
                </div>
            </div>
        </div>
    );
}
