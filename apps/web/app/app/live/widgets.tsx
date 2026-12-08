"use client";

import {useCallback, useEffect, useRef, useState} from "react";
import Link from "next/link";
import {
    CheckCircle2, Clock, DoorOpen, Ear, LogIn, LogOut, MessageSquareReply, NotebookPen, Phone, ShieldCheck, ShieldOff, UserCheck,
} from "lucide-react";
import {Textarea} from "@/components/ui/textarea";
import {useSocket} from "@/context/Socket";
import {apiFetch} from "@/lib/api";
import {cn} from "@/lib/utils";

/**
 * The widgets that came with the home-screen board: the counters, the alerts, the evening's
 * timeline and schedule, the referent's notes. Their data hooks are here too.
 */

const time = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit"});

/** "45 min", "1 h 05", and past a day "5 j 4 h" */
export function span(ms: number): string {
    const minutes = Math.max(0, Math.floor(ms / 60_000));
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours >= 24) return `${Math.floor(hours / 24)} j ${hours % 24} h`;
    const m = minutes % 60;
    return m ? `${hours} h ${String(m).padStart(2, "0")}` : `${hours} h`;
}

export type Tone = "alert" | "warn" | "good" | undefined;
const TONE: Record<Exclude<Tone, undefined>, string> = {
    alert: "border-destructive/50 bg-destructive/10 text-destructive",
    warn: "border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300",
    good: "border-emerald-600/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
};

export function Empty({children}: {children: React.ReactNode}) {
    return <p className="p-4 text-sm text-muted-foreground">{children}</p>;
}

/** « Compteurs »: a figure each, the way to the widget it counts (when on the board). */
export type Counter = {key: string; value: string; label: string; tone?: Tone; target?: string | null};

export function StatsWidget({counters, onGo, vertical}: {counters: Counter[]; onGo: (target: string) => void; vertical: boolean}) {
    return (
        <div className={cn("flex gap-2 p-2", vertical ? "flex-col" : "flex-wrap items-center")}>
            {counters.map(c => {
                const body = (
                    <>
                        <span className="text-base font-semibold tabular-nums">{c.value}</span>
                        <span className="text-sm">{c.label}</span>
                    </>
                );
                const cls = cn("flex items-baseline gap-1.5 rounded-md border px-3 py-1", c.tone ? TONE[c.tone] : "bg-background");
                return c.target ? (
                    <button key={c.key} type="button" onClick={() => onGo(c.target!)} title="Aller au widget"
                            className={cn(cls, "text-left transition-colors hover:border-primary/60 hover:shadow-sm")}>
                        {body}
                    </button>
                ) : <div key={c.key} className={cls}>{body}</div>;
            })}
        </div>
    );
}

/** « Alertes »: only what calls for the referent now, the most pressing first */
export type Alert = {key: string; tone: "alert" | "warn" | "info"; icon: React.ComponentType<{className?: string}>; text: string; detail?: string; href?: string; action?: React.ReactNode};

export function AlertsWidget({alerts}: {alerts: Alert[]}) {
    if (alerts.length === 0) {
        return (
            <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
                <CheckCircle2 className="size-4 text-emerald-600" aria-hidden/> Rien ne demande d&apos;agir pour l&apos;instant.
            </p>
        );
    }
    return (
        <ul className="divide-y">
            {alerts.map(a => {
                const Icon = a.icon;
                const text = (
                    <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{a.text}</span>
                        {a.detail && <span className="block text-xs text-muted-foreground">{a.detail}</span>}
                    </span>
                );
                return (
                    <li key={a.key} className={cn("flex items-center gap-3 border-l-4 px-4 py-2",
                        a.tone === "alert" ? "border-l-destructive" : a.tone === "warn" ? "border-l-amber-500" : "border-l-sky-500")}>
                        <Icon className={cn("size-4 shrink-0", a.tone === "alert" ? "text-destructive" : a.tone === "warn" ? "text-amber-600" : "text-sky-600")}/>
                        {a.href ? <Link href={a.href} className="flex min-w-0 flex-1 hover:underline">{text}</Link> : text}
                        {a.action}
                    </li>
                );
            })}
        </ul>
    );
}

/** GET /v1/permanence/evening */
export type TimelineItem = {at: string; kind: "arrived" | "left" | "manager" | "manager_end" | "opened" | "answered" | "ended" | "transmitted"; name: string | null; reference: string | null};
export type ScheduleItem = {userId: string; name: string; role: string; startsAt: string; endsAt: string; state: "present" | "expected" | "left"};
export type EveningSummary = {
    opened: number; answered: number; ended: number; transmitted: number;
    averageWaitMs: number | null; longestWaitMs: number | null; team: number;
};
/** `summary`: absent from an older server */
export type Evening = {permanence: {id: string} | null; timeline: TimelineItem[]; schedule: ScheduleItem[]; summary?: EveningSummary | null};

/**
 * The evening's timeline and schedule, read when one of their widgets is on the board, again when
 * the team or the écoutes change (gathered over two seconds), and every minute.
 */
export function useEvening(enabled: boolean) {
    const {socket} = useSocket();
    const [evening, setEvening] = useState<Evening | null>(null);
    const load = useCallback(() => apiFetch("/v1/permanence/evening").then(setEvening, () => undefined), []);
    useEffect(() => {
        if (!enabled) return;
        const first = setTimeout(() => void load(), 0);
        const timer = setInterval(() => void load(), 60_000);
        let pending: ReturnType<typeof setTimeout> | null = null;
        const onChange = () => {
            if (pending) return;
            pending = setTimeout(() => {
                pending = null;
                void load();
            }, 2000);
        };
        const events = ["presenceUpdate", "updateRequest", "ticketOpened", "ticketStatusUpdate", "ticketClosed", "message"];
        for (const e of events) socket?.on(e, onChange);
        return () => {
            clearTimeout(first);
            clearInterval(timer);
            if (pending) clearTimeout(pending);
            for (const e of events) socket?.off(e, onChange);
        };
    }, [enabled, socket, load]);
    return evening;
}

const KIND: Record<TimelineItem["kind"], {icon: React.ComponentType<{className?: string}>; text: (i: TimelineItem) => string; team: boolean}> = {
    arrived: {icon: LogIn, text: i => `${i.name} arrive`, team: true},
    left: {icon: LogOut, text: i => `${i.name} part`, team: true},
    manager: {icon: ShieldCheck, text: i => `${i.name} devient référent·e`, team: true},
    manager_end: {icon: ShieldOff, text: i => `${i.name} n'est plus référent·e`, team: true},
    opened: {icon: DoorOpen, text: i => `Écoute n°${i.reference} ouverte`, team: false},
    answered: {icon: MessageSquareReply, text: i => `${i.name} prend l'écoute n°${i.reference}`, team: false},
    ended: {icon: Ear, text: i => `Écoute n°${i.reference} terminée${i.name ? ` (${i.name})` : ""}`, team: false},
    transmitted: {icon: NotebookPen, text: i => `Transmission de l'écoute n°${i.reference} rédigée`, team: false},
};

export function TimelineWidget({items, show}: {items: TimelineItem[] | null; show: "all" | "ecoutes" | "team"}) {
    if (!items) return <Empty>Chargement…</Empty>;
    const list = items.filter(i => show === "all" || (show === "team") === KIND[i.kind].team);
    if (list.length === 0) return <Empty>Rien pour l&apos;instant.</Empty>;
    return (
        <ol className="relative space-y-0.5 p-3" aria-label="Chronologie, du plus récent au plus ancien">
            {list.map((i, n) => {
                const k = KIND[i.kind];
                const Icon = k.icon;
                return (
                    <li key={`${i.at}-${i.kind}-${i.reference ?? i.name}-${n}`} className="flex items-start gap-2.5 rounded-md px-1 py-1 text-sm">
                        <span className="w-11 shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">{time(i.at)}</span>
                        <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground"/>
                        <span className="min-w-0 flex-1">{k.text(i)}</span>
                    </li>
                );
            })}
        </ol>
    );
}

export function ScheduleWidget({items, now}: {items: ScheduleItem[] | null; now: number}) {
    if (!items) return <Empty>Chargement…</Empty>;
    if (items.length === 0) return <Empty>Personne n&apos;est inscrit sur le planning de cette permanence.</Empty>;
    return (
        <ul className="divide-y">
            {items.map((i, n) => {
                const late = i.state === "expected" && new Date(i.startsAt).getTime() < now;
                return (
                    <li key={`${i.userId}-${i.role}-${n}`} className="flex items-center gap-3 px-4 py-2 text-sm">
                        <span className={cn("size-2 shrink-0 rounded-full",
                            i.state === "present" ? "bg-emerald-500" : i.state === "left" ? "bg-muted-foreground/40" : late ? "bg-amber-500" : "bg-sky-500")}
                              aria-hidden/>
                        <span className="min-w-0 flex-1">
                            <span className={cn("block truncate font-medium", i.state === "left" && "text-muted-foreground")}>{i.name}</span>
                            <span className="block text-xs text-muted-foreground">{i.role} · {time(i.startsAt)} – {time(i.endsAt)}</span>
                        </span>
                        <span className={cn("shrink-0 text-xs", late ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>
                            {i.state === "present" ? "Là" : i.state === "left" ? "Parti·e" : late ? "En retard" : `À ${time(i.startsAt)}`}
                        </span>
                    </li>
                );
            })}
        </ul>
    );
}

/** GET /v1/voice/support: the calls whose volunteer asks for support (socket "voiceSupportRequest") */
export type SupportRequest = {channelId: string; ticketId: number; volunteerName: string; at: string};

export function useSupportRequests() {
    const {socket} = useSocket();
    const [requests, setRequests] = useState<SupportRequest[]>([]);
    useEffect(() => {
        let gone = false;
        apiFetch("/v1/voice/support")
            .then((res: {requests?: SupportRequest[]}) => !gone && setRequests(res.requests ?? []))
            .catch(() => undefined);
        if (!socket) return () => {
            gone = true;
        };
        const onRequest = (r: SupportRequest & {requested?: boolean}) => {
            if (!r?.channelId) return;
            setRequests(list => r.requested === false
                ? list.filter(x => x.channelId !== r.channelId)
                : r.ticketId ? [...list.filter(x => x.channelId !== r.channelId), r] : list);
        };
        socket.on("voiceSupportRequest", onRequest);
        return () => {
            gone = true;
            socket.off("voiceSupportRequest", onRequest);
        };
    }, [socket]);
    return requests;
}

const NOTES_KEY = "live_notes";
/** Room for the notes in a preference (8 KB with the rest of the value, accents taking two bytes) */
export const NOTES_MAX = 3000;

/**
 * « Notes »: the referent's notepad for this permanence, theirs only (saved on their account a
 * moment after they stop typing). A new permanence starts from a blank page.
 */
export function NotesWidget({eventId}: {eventId: string}) {
    const [text, setText] = useState<string | null>(null);
    const [saved, setSaved] = useState<"saved" | "saving" | "error" | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const latest = useRef<string | null>(null);
    useEffect(() => {
        let gone = false;
        apiFetch(`/v1/me/preferences/${NOTES_KEY}`)
            .then((res: {value?: {eventId?: unknown; text?: unknown} | null}) => {
                if (gone) return;
                const v = res?.value;
                setText(v && v.eventId === eventId && typeof v.text === "string" ? v.text : "");
            })
            .catch(() => !gone && setText(""));
        return () => {
            gone = true;
        };
    }, [eventId]);
    const save = useCallback(() => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        const value = latest.current;
        latest.current = null;
        if (value === null) return;
        setSaved("saving");
        apiFetch(`/v1/me/preferences/${NOTES_KEY}`, {method: "PUT", body: JSON.stringify({value: {eventId, text: value}})})
            .then(() => setSaved("saved"), () => setSaved("error"));
    }, [eventId]);
    useEffect(() => save, [save]);
    if (text === null) return <Empty>Chargement…</Empty>;
    return (
        <div className="flex h-full flex-col gap-1 p-3">
            <Textarea value={text} maxLength={NOTES_MAX} aria-label="Notes de la permanence"
                      placeholder="Pour vous seul·e : à faire, à transmettre au prochain référent…"
                      onChange={(e) => {
                          setText(e.target.value);
                          latest.current = e.target.value;
                          if (timer.current) clearTimeout(timer.current);
                          timer.current = setTimeout(save, 800);
                      }}
                      onBlur={save}
                      className="min-h-0 flex-1 resize-none"/>
            <p className="flex items-center gap-1 text-xs text-muted-foreground" aria-live="polite">
                {saved === "saving" ? <><Clock className="size-3" aria-hidden/> Enregistrement…</>
                    : saved === "error" ? <span className="text-destructive">Pas enregistré : réessayez dans un instant.</span>
                        : saved === "saved" ? <><CheckCircle2 className="size-3" aria-hidden/> Enregistré</> : "Visible de vous seul·e."}
                <span className="ml-auto tabular-nums">{text.length}/{NOTES_MAX}</span>
            </p>
        </div>
    );
}

/** « Horloge »: the time, how far the permanence has gone, when new écoutes stop. Its own clock, every few seconds. */
export function ClockWidget({start, end, cutoffAt, paused, band}: {start: string; end: string; cutoffAt: string | null; paused: boolean; band: boolean}) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 5000);
        return () => clearInterval(timer);
    }, []);
    const from = new Date(start).getTime(), to = new Date(end).getTime();
    const progress = Math.min(1, Math.max(0, (now - from) / Math.max(1, to - from)));
    const clock = new Date(now).toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit"});
    const cutoff = cutoffAt ? new Date(cutoffAt).getTime() : null;
    const note = paused ? "Nouvelles écoutes suspendues"
        : cutoff && now >= cutoff ? `Nouvelles écoutes fermées depuis ${time(cutoffAt!)}`
            : cutoff ? `Nouvelles écoutes jusqu'à ${time(cutoffAt!)}` : null;
    const bar = (
        <div className="h-2 min-w-24 flex-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Avancement de la permanence"
             aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
            <div className="h-full rounded-full bg-primary transition-[width] duration-1000" style={{width: `${progress * 100}%`}}/>
        </div>
    );
    const left = to - now > 0 ? `fin dans ${span(to - now)}` : "terminée";
    if (band) {
        return (
            <div className="flex h-full items-center gap-4 px-4 text-sm">
                <span className="text-xl font-semibold tabular-nums">{clock}</span>
                <span className="tabular-nums text-muted-foreground">{time(start)}</span>
                {bar}
                <span className="tabular-nums text-muted-foreground">{time(end)}</span>
                <span className="font-medium">{left}</span>
                {note && <span className={cn("text-xs", paused ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>{note}</span>}
            </div>
        );
    }
    return (
        <div className="flex h-full flex-col justify-center gap-2 px-4 py-2">
            <div className="flex items-baseline gap-3">
                <span className="text-3xl font-semibold tabular-nums">{clock}</span>
                <span className="text-sm font-medium">{left}</span>
            </div>
            <div className="flex items-center gap-2 text-xs tabular-nums text-muted-foreground">{time(start)} {bar} {time(end)}</div>
            <p className="text-xs text-muted-foreground">
                {now > from ? `Commencée il y a ${span(now - from)}` : `Commence à ${time(start)}`}
                {note && <span className={cn(paused && "text-amber-700 dark:text-amber-300")}> · {note}</span>}
            </p>
        </div>
    );
}

/** « Bilan de la soirée »: the evening in figures, from the API (counted on the whole evening). */
export function EveningWidget({summary, narrow}: {summary: EveningSummary | null | undefined; narrow: boolean}) {
    if (summary === undefined) return <Empty>Chargement…</Empty>;
    if (summary === null) return <Empty>Le bilan n&apos;est pas disponible.</Empty>;
    const figures: [string, string, string?][] = [
        [String(summary.opened), summary.opened > 1 ? "écoutes ouvertes" : "écoute ouverte"],
        [String(summary.answered), summary.answered > 1 ? "prises en charge" : "prise en charge"],
        [String(summary.ended), summary.ended > 1 ? "terminées" : "terminée"],
        [String(summary.transmitted), summary.transmitted > 1 ? "transmissions" : "transmission"],
        [summary.averageWaitMs === null ? "–" : span(summary.averageWaitMs), "attente moyenne", "De l'ouverture au premier message de l'équipe"],
        [summary.longestWaitMs === null ? "–" : span(summary.longestWaitMs), "attente la plus longue"],
        [String(summary.team), summary.team > 1 ? "membres venus" : "membre venu"],
    ];
    return (
        <dl className={cn("grid gap-x-4 gap-y-3 p-4", narrow ? "grid-cols-2" : "grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]")}>
            {figures.slice(0, narrow ? 4 : undefined).map(([value, label, title]) => (
                <div key={label} title={title}>
                    <dt className="sr-only">{label}</dt>
                    <dd className="text-xl font-semibold tabular-nums">{value}</dd>
                    <dd className="text-xs text-muted-foreground" aria-hidden>{label}</dd>
                </div>
            ))}
        </dl>
    );
}

/** « Équipe »: everyone there, what they are doing */
export type TeamMember = {id: string; name: string; manager: boolean; ticket: {channelId: string; reference: string} | null};

export function TeamWidget({members, sort}: {members: TeamMember[]; sort: "state" | "name"}) {
    if (members.length === 0) return <Empty>Personne n&apos;a encore rejoint la permanence.</Empty>;
    const rank = (m: TeamMember) => (m.manager ? 0 : m.ticket ? 1 : 2);
    const list = [...members].sort((a, b) => (sort === "state" ? rank(a) - rank(b) : 0) || a.name.localeCompare(b.name, "fr"));
    return (
        <ul className="divide-y">
            {list.map(m => (
                <li key={m.id} className="flex items-center gap-3 px-4 py-2 text-sm">
                    {m.manager ? <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden/>
                        : m.ticket ? <Ear className="size-4 shrink-0 text-sky-600" aria-hidden/>
                            : <UserCheck className="size-4 shrink-0 text-emerald-600" aria-hidden/>}
                    <span className="min-w-0 flex-1 truncate font-medium">{m.name}</span>
                    {m.ticket ? (
                        <Link href={`/app/ticket/${m.ticket.channelId}`} className="shrink-0 text-xs text-sky-700 hover:underline dark:text-sky-400">
                            En écoute · n°{m.ticket.reference}
                        </Link>
                    ) : (
                        <span className={cn("shrink-0 text-xs", m.manager ? "text-muted-foreground" : "text-emerald-700 dark:text-emerald-400")}>
                            {m.manager ? "Référent·e" : "Libre"}
                        </span>
                    )}
                </li>
            ))}
        </ul>
    );
}

/** « Numéros utiles »: where to direct a person; national French numbers, free of charge */
const RESOURCES: {number: string; name: string; detail: string}[] = [
    {number: "15", name: "SAMU", detail: "Urgence médicale, danger immédiat"},
    {number: "112", name: "Urgences", detail: "Numéro d'urgence européen"},
    {number: "3114", name: "Prévention du suicide", detail: "24 h/24, 7 j/7"},
    {number: "114", name: "Urgences par SMS", detail: "Pour qui ne peut pas parler ou entendre"},
    {number: "119", name: "Enfance en danger", detail: "24 h/24, 7 j/7"},
    {number: "3919", name: "Violences Femmes Info", detail: "24 h/24, 7 j/7"},
    {number: "0 800 235 236", name: "Fil Santé Jeunes", detail: "Pour les 12–25 ans"},
];

export function ResourcesWidget() {
    return (
        <div className="p-2">
            <ul className="space-y-0.5">
                {RESOURCES.map(r => (
                    <li key={r.number} className="flex items-center gap-3 rounded-md px-2 py-1.5 text-sm">
                        <Phone className="size-4 shrink-0 text-muted-foreground" aria-hidden/>
                        <span className="min-w-0 flex-1">
                            <span className="block font-medium">{r.name}</span>
                            <span className="block truncate text-xs text-muted-foreground">{r.detail}</span>
                        </span>
                        <span className="shrink-0 select-all font-semibold tabular-nums">{r.number}</span>
                    </li>
                ))}
            </ul>
            <p className="px-2 pt-2 text-xs text-muted-foreground">En cas de danger immédiat, suivez la procédure d&apos;urgence de l&apos;association.</p>
        </div>
    );
}
