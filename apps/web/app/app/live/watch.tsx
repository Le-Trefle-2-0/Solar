"use client";

import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {DiveLink} from "@/lib/dive";
import {ArrowDown, ExternalLink, Eye, PhoneCall, Repeat2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {useSocket} from "@/context/Socket";
import {apiFetch} from "@/lib/api";
import type {MsgWithID} from "@/lib/interface";
import {cn} from "@/lib/utils";

/**
 * « Écoutes en parallèle »: several écoutes in progress side by side, one column each, their
 * conversation as it goes (as the Chat Permanence shows the team's), to supervise them at once.
 * The conversations are to read only: nothing can be written from here, so nothing reaches the
 * person by mistake; « Ouvrir » leads to the écoute itself. Reading does not mark anything as read.
 * Each column has the referent's actions on its écoute (`action`): give it to a free volunteer
 * (« Attribuer », « Réattribuer »), its information, listening in on its call when support is asked,
 * closing or archiving it. The écoutes waiting for a volunteer can be followed too (an option).
 *
 * The columns show the écoutes that call for a look first, each column staying on its écoute while
 * it goes on; any column can be switched to another écoute (for the time of the page).
 */

export type Watched = {
    channelId: string;
    reference: string;
    volunteerName: string;
    createdAt: string;
    callStartedAt: string | null;
    /** What calls for a look (« Sans réponse depuis 12 min »…), if anything */
    signal: {text: string; level: 1 | 2} | null;
    /** The conversation as it is (the fictional board): nothing read from the server */
    messages?: MsgWithID[];
    /** Waiting for a volunteer (nobody to name yet) */
    waiting?: boolean;
};

/** Room for one column at least, in px */
const COLUMN_MIN_PX = 260;
const MESSAGES = 40;

const time = (ms: number) => new Date(ms).toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit"});
const isPerson = (id: string) => id === "guest" || id.startsWith("guest_");

/** Both lists in one, each message once, in order (the latest copy of each) */
function merge(list: MsgWithID[] | null, more: MsgWithID[]) {
    const byId = new Map<number | string, MsgWithID>();
    for (const m of [...(list ?? []), ...more]) byId.set(m.id ?? `${m.timestamp}-${m.author?.id}`, m);
    return [...byId.values()].sort((a, b) => a.timestamp - b.timestamp || Number(a.id ?? 0) - Number(b.id ?? 0));
}

/**
 * The conversation of an écoute, kept current by the socket (`given`: that one, nothing read): the
 * last messages, then the earlier ones as the column is scrolled up (`older`), to its beginning.
 */
function useConversation(channelId: string, given?: MsgWithID[]) {
    const {socket} = useSocket();
    // Of one écoute: another one followed in the column starts afresh. `complete`: all of it is there
    const [state, setState] = useState<{channelId: string; messages: MsgWithID[] | null; complete: boolean}>({channelId, messages: null, complete: false});
    const mine = state.channelId === channelId ? state : {channelId, messages: null, complete: false};
    const messages = mine.messages, complete = mine.complete;
    const [loadingOlder, setLoadingOlder] = useState(false);
    const fixed = !!given;
    useEffect(() => {
        if (fixed) return;
        let gone = false;
        const of = (s: typeof state) => (s.channelId === channelId ? s : {channelId, messages: null, complete: false});
        const setMessages = (f: (m: MsgWithID[] | null) => MsgWithID[] | null) => setState(s => {
            const cur = of(s);
            return {...cur, messages: f(cur.messages)};
        });
        const setComplete = () => setState(s => ({...of(s), complete: true}));
        const load = () => apiFetch(`/v1/messages/${channelId}?limit=${MESSAGES}`)
            .then((data: MsgWithID[]) => {
                if (gone) return;
                const list = Array.isArray(data) ? data : [];
                setMessages(m => merge(m, list));
                if (list.length < MESSAGES) setComplete();
            }, () => !gone && setMessages(m => m ?? []));
        void load();
        if (!socket) return () => {
            gone = true;
        };
        const onMessage = (m: MsgWithID) => {
            if (m?.channel?.id !== channelId) return;
            setMessages(list => {
                if (!list) return list;
                if (m.id && list.some(x => x.id === m.id)) return list;
                return [...list, m];
            });
        };
        const onEdit = (m: {messageID?: number; id?: number; content?: string; channelID?: string}) => {
            const id = m.messageID ?? m.id;
            if (id === undefined || typeof m.content !== "string") return;
            setMessages(list => list?.map(x => (x.id === id ? {...x, content: m.content!, edited: true} : x)) ?? list);
        };
        const onDelete = (m: {messageID: number}) => setMessages(list => list?.filter(x => x.id !== m.messageID) ?? list);
        // Missed events (a reconnection): read again now and then
        const timer = setInterval(() => void load(), 60_000);
        socket.on("message", onMessage);
        socket.on("messageEdit", onEdit);
        socket.on("messageDelete", onDelete);
        socket.on("connect", load);
        return () => {
            gone = true;
            clearInterval(timer);
            socket.off("message", onMessage);
            socket.off("messageEdit", onEdit);
            socket.off("messageDelete", onDelete);
            socket.off("connect", load);
        };
    }, [socket, channelId, fixed]);

    /** The messages before the first one shown; false when there are none left */
    const older = async () => {
        const first = messages?.[0];
        if (fixed || complete || loadingOlder || !first) return false;
        setLoadingOlder(true);
        try {
            const data: MsgWithID[] = await apiFetch(`/v1/messages/${channelId}?limit=${MESSAGES}&before=${first.timestamp}`);
            const list = Array.isArray(data) ? data : [];
            setState(s => s.channelId !== channelId ? s
                : {channelId, messages: merge(s.messages, list), complete: s.complete || list.length < MESSAGES});
            return list.length > 0;
        } catch {
            return false;
        } finally {
            setLoadingOlder(false);
        }
    };
    return {messages: given ?? messages, older, complete: fixed || complete, loadingOlder};
}

function Column({watched, others, onSwitch, action}: {watched: Watched; others: Watched[]; onSwitch: (channelId: string) => void; action?: React.ReactNode}) {
    const {messages, older, complete, loadingOlder} = useConversation(watched.channelId, watched.messages);
    const scroller = useRef<HTMLDivElement>(null);
    // Follows the conversation, unless the referent scrolled up to read
    const atBottom = useRef(true);
    const [behind, setBehind] = useState(false);
    // Earlier messages put above: where the reading was stays in place (the height before)
    const prepending = useRef<number | null>(null);
    const count = useRef(0);
    useLayoutEffect(() => {
        const el = scroller.current;
        if (!el || !messages) return;
        const grew = messages.length > count.current;
        count.current = messages.length;
        if (prepending.current !== null) {
            el.scrollTop += el.scrollHeight - prepending.current;
            prepending.current = null;
        } else if (atBottom.current) el.scrollTop = el.scrollHeight;
        else if (grew) setBehind(true);
    }, [messages]);
    // Near the top: the messages before
    const readEarlier = async () => {
        const el = scroller.current;
        if (!el || complete || loadingOlder) return;
        prepending.current = el.scrollHeight;
        if (!await older()) prepending.current = null;
    };
    const last = messages?.at(-1);
    return (
        <section aria-label={`Écoute n°${watched.reference}, ${watched.volunteerName}`} data-dive-target={watched.channelId}
                 className={cn("flex min-h-0 min-w-0 flex-col rounded-lg border bg-background",
                     watched.signal?.level === 2 ? "border-destructive/50" : watched.signal ? "border-amber-500/50" : "")}>
            <header className="flex shrink-0 items-center gap-1.5 border-b px-2.5 py-1.5">
                <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                        {watched.waiting
                            ? <>Écoute n°{watched.reference} <span className="text-xs font-normal text-muted-foreground">· en attente</span></>
                            : <>{watched.volunteerName} <span className="text-xs font-normal text-muted-foreground">n°{watched.reference}</span></>}
                    </p>
                    <p className={cn("truncate text-xs",
                        watched.signal?.level === 2 ? "text-destructive" : watched.signal ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>
                        {watched.callStartedAt
                            ? <span className="inline-flex items-center gap-1"><PhoneCall className="size-3" aria-hidden/> En appel vocal</span>
                            : watched.signal?.text ?? (last ? `Dernier message à ${time(last.timestamp)}` : "Pas encore de message")}
                    </p>
                </div>
                {action}
                {others.length > 0 && (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button size="icon" variant="ghost" className="size-7 shrink-0" aria-label="Suivre une autre écoute dans cette colonne" title="Suivre une autre écoute">
                                <Repeat2 aria-hidden/>
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-64">
                            <DropdownMenuLabel className="text-xs text-muted-foreground">Suivre dans cette colonne</DropdownMenuLabel>
                            <DropdownMenuRadioGroup value={watched.channelId} onValueChange={onSwitch}>
                                {others.map(o => (
                                    <DropdownMenuRadioItem key={o.channelId} value={o.channelId}>
                                        {o.waiting ? `En attente · n°${o.reference}` : `${o.volunteerName} · n°${o.reference}`}
                                    </DropdownMenuRadioItem>
                                ))}
                            </DropdownMenuRadioGroup>
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
                <Button asChild size="icon" variant="ghost" className="size-7 shrink-0">
                    <DiveLink channelId={watched.channelId} aria-label={`Ouvrir l'écoute n°${watched.reference}`} title="Ouvrir l'écoute">
                        <ExternalLink aria-hidden/>
                    </DiveLink>
                </Button>
            </header>
            <div className="relative min-h-0 flex-1">
                <div ref={scroller} data-dive-scroll className="absolute inset-0 space-y-1.5 overflow-y-auto p-2"
                     aria-live="polite" aria-relevant="additions"
                     onScroll={(e) => {
                         const el = e.currentTarget;
                         atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
                         if (atBottom.current) setBehind(false);
                         if (el.scrollTop < 80) void readEarlier();
                     }}>
                    {messages && messages.length > 0 && (
                        <p className="py-1 text-center text-[11px] text-muted-foreground">
                            {complete ? "Début de la conversation"
                                : loadingOlder ? "Chargement des messages précédents…"
                                    : <button type="button" className="underline-offset-2 hover:underline" onClick={() => void readEarlier()}>Messages précédents</button>}
                        </p>
                    )}
                    {messages === null ? <p className="p-2 text-xs text-muted-foreground">Chargement…</p>
                        : messages.length === 0 ? <p className="p-2 text-xs text-muted-foreground">Aucun message pour l&apos;instant.</p>
                            : messages.map((m, i) => {
                                if (m.system) return <p key={m.id ?? i} className="text-center text-[11px] text-muted-foreground">{m.content}</p>;
                                const person = isPerson(m.author.id);
                                return (
                                    <div key={m.id ?? i} className={cn("flex flex-col", person ? "items-start" : "items-end")}>
                                        <div data-dive-msg={m.id} className={cn("max-w-[92%] rounded-lg px-2 py-1 text-[13px] leading-snug",
                                            m.internal ? "border border-dashed border-amber-500/60 bg-amber-500/5"
                                                : person ? "bg-muted" : "bg-primary/10")}>
                                            <span className="block text-[11px] text-muted-foreground">
                                                {person ? "Personne" : m.internal ? `Note · ${m.author.name}` : m.author.name} · {time(m.timestamp)}{m.edited ? " · modifié" : ""}
                                            </span>
                                            <span className="whitespace-pre-wrap break-words">{m.content}</span>
                                        </div>
                                    </div>
                                );
                            })}
                </div>
                {behind && (
                    <button type="button" onClick={() => {
                        const el = scroller.current;
                        if (el) el.scrollTop = el.scrollHeight;
                        atBottom.current = true;
                        setBehind(false);
                    }}
                            className="absolute inset-x-0 bottom-2 mx-auto flex w-fit items-center gap-1 rounded-full border bg-background px-2.5 py-0.5 text-xs shadow-md hover:bg-muted">
                        <ArrowDown className="size-3" aria-hidden/> Nouveaux messages
                    </button>
                )}
            </div>
        </section>
    );
}

/**
 * The columns: as many as asked (`count`, « auto »: as many as fit, 4 at most), never more than
 * there are écoutes. `ecoutes`: in progress, those that call for a look first.
 */
export function WatchWidget({ecoutes, count, action}: {
    ecoutes: Watched[];
    count: "auto" | "2" | "3" | "4";
    /** Beside a column's title: what can be done with its écoute (give it to a volunteer) */
    action?: (watched: Watched) => React.ReactNode;
}) {
    const box = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);
    useEffect(() => {
        const el = box.current;
        if (!el) return;
        const observer = new ResizeObserver(() => setWidth(el.clientWidth));
        observer.observe(el);
        return () => observer.disconnect();
    }, []);
    const fit = Math.max(1, Math.min(4, Math.floor((width || COLUMN_MIN_PX) / COLUMN_MIN_PX)));
    const columns = Math.min(count === "auto" ? fit : Number(count), Math.max(1, ecoutes.length));
    // The écoute each column follows: kept while it goes on (a column doesn't change under the eyes
    // when another écoute calls for a look), or switched by the referent; a free column takes the
    // next one in the order given
    const [chosen, setChosen] = useState<(string | null)[]>([]);
    const live = new Set(ecoutes.map(e => e.channelId));
    const shown: Watched[] = [];
    for (let i = 0; i < columns; i++) {
        const pick = chosen[i];
        const kept = pick && live.has(pick) && !shown.some(s => s.channelId === pick) ? ecoutes.find(e => e.channelId === pick) : undefined;
        const next = kept ?? ecoutes.find(e => !shown.some(s => s.channelId === e.channelId) && !chosen.slice(i + 1).includes(e.channelId));
        if (next) shown.push(next);
    }
    const shownIds = shown.map(w => w.channelId);
    if (shownIds.join(",") !== chosen.slice(0, shownIds.length).join(",")) setChosen([...shownIds, ...chosen.slice(shownIds.length)]);
    return (
        <div ref={box} className="h-full p-2">
            {ecoutes.length === 0 ? (
                <p className="flex items-center gap-2 p-2 text-sm text-muted-foreground"><Eye className="size-4" aria-hidden/> Aucune écoute en cours à suivre.</p>
            ) : (
                <div className="grid h-full gap-2" style={{gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))`}}>
                    {shown.map((w, i) => (
                        <Column key={w.channelId} watched={w} action={action?.(w)}
                                others={ecoutes.filter(e => e.channelId !== w.channelId)}
                                onSwitch={(channelId) => setChosen(c => {
                                    const next = shown.map(s => s.channelId as string | null);
                                    // Already in another column: the two swap
                                    const other = next.indexOf(channelId);
                                    if (other >= 0) next[other] = next[i];
                                    next[i] = channelId;
                                    return next.length >= c.length ? next : [...next, ...c.slice(next.length)];
                                })}/>
                    ))}
                </div>
            )}
        </div>
    );
}
