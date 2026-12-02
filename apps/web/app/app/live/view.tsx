"use client";

import {useCallback, useEffect, useState} from "react";
import Link from "next/link";
import {Clock, Ear, Hourglass, Megaphone, UserCheck} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {Skeleton} from "@/components/ui/skeleton";
import {useSocket} from "@/context/Socket";
import {apiFetch} from "@/lib/api";
import {cn} from "@/lib/utils";

/**
 * The permanence in progress, for those who assign écoutes: who waits and for how long, who is
 * free, who is listening, who is expected but not there, and today's figures for those who may
 * see the statistics. Kept current by the socket (arrivals, écoutes opening and ending), the
 * waiting times move every 15 seconds. "Appeler du renfort" notifies the volunteers who are not
 * there (on their phones), as in the mobile app.
 */

type Present = {
    id: string;
    name: string;
    status: "available" | "in_ticket";
    ticket: { channelId: string; reference: string } | null;
};

type PresenceState = {
    permanence: { id: string; title: string; start: string; end: string } | null;
    team: { present: Present[]; expected: { id: string; name: string }[] } | null;
    /** The reinforcement calls of this permanence (absent from an older server) */
    reinforcement?: { count: number; lastAt: string | null } | null;
};

type TicketRow = {
    id: number;
    channelId: string | null;
    statusName: string;
    assignedUserId: string | null;
    source?: string | null;
    createdAt: string;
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

export function LiveView({mayStats}: { mayStats: boolean }) {
    const {socket} = useSocket();
    const [presence, setPresence] = useState<PresenceState | null>(null);
    const [tickets, setTickets] = useState<TicketRow[]>([]);
    const [today, setToday] = useState<Today | null>(null);
    const [now, setNow] = useState(() => Date.now());
    const [calling, setCalling] = useState(false);
    const [confirm, confirmDialog] = useConfirm();

    const load = useCallback(() => Promise.all([
        apiFetch("/v1/permanence/presence").then(setPresence, () => undefined),
        apiFetch("/v1/tickets").then(res => {
            if (res?.success) setTickets(res.tickets ?? []);
        }, () => undefined),
    ]), []);

    useEffect(() => {
        const first = setTimeout(() => void load(), 0);
        const tick = setInterval(() => setNow(Date.now()), TICK_MS);
        // The permanence may start or end while the page is open
        const refresh = setInterval(() => void load(), 60_000);
        const onChange = () => void load();
        socket?.on("presenceUpdate", onChange);
        socket?.on("updateRequest", onChange);
        return () => {
            clearTimeout(first);
            clearInterval(tick);
            clearInterval(refresh);
            socket?.off("presenceUpdate", onChange);
            socket?.off("updateRequest", onChange);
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
                <p className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
                    {permanence.title} · {time(permanence.start)} – {time(permanence.end)}
                </p>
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
                            <CardTitle>En attente ({waiting.length})</CardTitle>
                            {waiting.length > 0 && <CardDescription>Ouvrez une écoute pour l&apos;attribuer.</CardDescription>}
                        </CardHeader>
                        <CardContent className="space-y-1">
                            {waiting.length === 0
                                ? <p className="text-sm text-muted-foreground">Aucune écoute n&apos;attend.</p>
                                : waiting.map((t, i) => (
                                    <Person key={t.id} icon={Hourglass} className="text-destructive"
                                            name={`Écoute n°${t.id} · ${t.source === "discord" ? "Discord" : "Site"}`}
                                            detail={span(waits[i])}
                                            href={t.channelId ? `/app/ticket/${t.channelId}` : undefined}/>
                                ))}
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
