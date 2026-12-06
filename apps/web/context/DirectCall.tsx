"use client";

import React, {createContext, useCallback, useContext, useEffect, useRef, useState} from "react";
import {useRouter} from "next/navigation";
import {Phone, PhoneOff} from "lucide-react";
import {toast} from "sonner";
import {apiFetch} from "@/lib/api";
import {useSocket} from "@/context/Socket";
import {useVoice} from "@/context/Voice";
import {silencedForMe} from "@/lib/presence-store";
import {isDesktop, isWindowActive, showNotification} from "@/lib/desktop";
import {playEvent} from "@/lib/sounds";
import {Avatar, AvatarFallback, AvatarImage} from "@/components/ui/avatar";
import {Button} from "@/components/ui/button";

/**
 * Calls in a private conversation. The audio is the voice service's "direct" room of the
 * conversation, joined through the Voice context like any other room; this adds the ringing:
 * - the caller joins the room and rings ("directCall" events, POST /v1/voice/direct); with no
 *   answer within RING_FOR_MS the call is missed, a refusal hangs up with a word;
 * - the one called sees a card in every tab, which rings (Paramètres > Sons, "Appel entrant")
 *   unless they are in "Ne pas déranger", and answers (joins the room and opens the conversation)
 *   or declines; answering or declining in one tab stops the others;
 * - leaving the room, from the conversation or the voice panel, hangs up for both.
 */

/** How long a call rings before it is missed */
export const RING_FOR_MS = 45_000;
/** The ringtone (the motif twice, about 4.4 s), then a pause: it comes back every 7 s */
const RING_EVERY_MS = 7_000;
/** The other one gone (tab closed, connection lost) for this long: the call is over */
const ALONE_FOR_MS = 8_000;

type CallState = "ringing" | "answered" | "declined" | "cancelled" | "missed" | "ended";
type Caller = {id: string; name: string; image: string | null};
type CallEvent = {channelId: string; state: CallState; from: Caller; at: number};

/** The call I am in, or ringing out */
interface ActiveCall {
    channelId: string;
    /** The other member */
    name: string;
    outgoing: boolean;
    answered: boolean;
}

interface DirectCallValue {
    /** The call of this conversation, if any: ringing out, or going on */
    callOf: (channelId: string) => {ringing: boolean; answered: boolean} | null;
    call: (channelId: string, name: string) => Promise<void>;
    /** Back into a call going on (after a reload, from another device), without ringing */
    rejoin: (channelId: string, name: string) => Promise<void>;
    hangUp: () => void;
}

const DirectCallContext = createContext<DirectCallValue>({
    callOf: () => null,
    call: async () => undefined,
    rejoin: async () => undefined,
    hangUp: () => undefined,
});

export const useDirectCall = () => useContext(DirectCallContext);

const signal = (channelId: string, state: CallState) =>
    apiFetch("/v1/voice/direct", {method: "POST", body: JSON.stringify({channelId, state})}).catch(() => undefined);

const label = (name: string) => `Appel avec ${name}`;

export function DirectCallProvider({userId, children}: {userId: string; children: React.ReactNode}) {
    const {socket} = useSocket();
    const router = useRouter();
    const {room, participants, join, leave} = useVoice();
    const [active, setActiveState] = useState<ActiveCall | null>(null);
    // Read by the event handlers and effects below without running again for each change
    const activeRef = useRef<ActiveCall | null>(null);
    const setActive = useCallback((next: ActiveCall | null) => {
        activeRef.current = next;
        setActiveState(next);
    }, []);
    useEffect(() => {
        activeRef.current = active;
    }, [active]);
    const [incoming, setIncoming] = useState<CallEvent | null>(null);
    /** The call ended on the other side (refused, hung up): nothing to tell them when leaving */
    const endedByOther = useRef<string | null>(null);

    const call = useCallback(async (channelId: string, name: string) => {
        endedByOther.current = null;
        setActive({channelId, name, outgoing: true, answered: false});
        // Rings only once in the room: a refusal of the voice service is shown, nobody is called
        if (await join({type: "direct", channelId, label: label(name)})) await signal(channelId, "ringing");
        else if (activeRef.current?.channelId === channelId) setActive(null);
    }, [join, setActive]);

    const rejoin = useCallback(async (channelId: string, name: string) => {
        endedByOther.current = null;
        setActive({channelId, name, outgoing: false, answered: true});
        if (!(await join({type: "direct", channelId, label: label(name)})) && activeRef.current?.channelId === channelId) setActive(null);
    }, [join, setActive]);

    const hangUp = useCallback(() => leave(), [leave]);

    // Leaving the room (here, from the voice panel, or refused by the service) ends the call: the
    // other side is told, unless it is them who ended it
    const previousRoom = useRef(room);
    useEffect(() => {
        const was = previousRoom.current;
        previousRoom.current = room;
        if (was?.type !== "direct" || (room?.type === "direct" && room.channelId === was.channelId)) return;
        const current = activeRef.current;
        if (current?.channelId === was.channelId) {
            if (endedByOther.current !== was.channelId) void signal(was.channelId, current.answered || !current.outgoing ? "ended" : "cancelled");
            setActive(null);
        }
        endedByOther.current = null;
    }, [room, setActive]);

    // The other one is there: answered (set while rendering, as React advises for state that
    // follows other state). Then gone for a while (without hanging up): over.
    const someoneElse = participants.some(p => !p.self);
    const inActiveRoom = !!active && room?.type === "direct" && room.channelId === active.channelId;
    if (active && inActiveRoom && someoneElse && !active.answered) setActiveState({...active, answered: true});
    useEffect(() => {
        if (!active || !inActiveRoom || someoneElse || !active.answered) return;
        const timer = window.setTimeout(() => {
            toast(`Appel terminé avec ${active.name}.`);
            leave();
        }, ALONE_FOR_MS);
        return () => window.clearTimeout(timer);
    }, [someoneElse, active, inActiveRoom, leave]);

    // Ringing out: missed without an answer in time
    useEffect(() => {
        if (!active?.outgoing || active.answered) return;
        const {channelId, name} = active;
        const timer = window.setTimeout(() => {
            endedByOther.current = channelId;
            void signal(channelId, "missed");
            toast(`${name} n'a pas répondu.`);
            leave();
        }, RING_FOR_MS);
        return () => window.clearTimeout(timer);
    }, [active, leave]);

    // A call already ringing when the page opens (after the phone's notice, a reload)
    useEffect(() => {
        let cancelled = false;
        apiFetch("/v1/voice/direct/ringing")
            .then((res: {calls: CallEvent[]}) => {
                const latest = res.calls.at(-1);
                if (!cancelled && latest) setIncoming(current => current ?? latest);
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, []);

    // What the other side does, and my other tabs
    useEffect(() => {
        if (!socket) return;
        const onCall = (e: CallEvent) => {
            if (!e?.channelId || !e.from) return;
            const mine = e.from.id === userId;
            if (e.state === "ringing") {
                if (!mine) setIncoming(e);
                return;
            }
            // Answered or declined in one of my tabs, or given up by the caller
            setIncoming(current => (current?.channelId === e.channelId ? null : current));
            if (mine) return;
            const current = activeRef.current;
            if (current?.channelId !== e.channelId || (e.state !== "declined" && e.state !== "ended")) return;
            endedByOther.current = e.channelId;
            // "ended": the API closes the room, and the voice context leaves by itself
            if (e.state === "declined") {
                toast(`${current.name} a refusé l'appel.`);
                leave();
            }
        };
        socket.on("directCall", onCall);
        return () => {
            socket.off("directCall", onCall);
        };
    }, [socket, userId, leave, setActive]);

    // An incoming call rings until answered, declined or given up (and never longer than a call
    // rings out), silently in "Ne pas déranger". In the desktop app, a notice when in the background.
    useEffect(() => {
        if (!incoming) return;
        const quiet = silencedForMe("addressed");
        if (!quiet) playEvent("directCall");
        const ring = quiet ? undefined : window.setInterval(() => playEvent("directCall"), RING_EVERY_MS);
        // The time left (the server's clock may differ a little: at least a few seconds)
        const left = incoming.at + RING_FOR_MS + 5_000 - Date.now();
        const giveUp = window.setTimeout(() => setIncoming(null), Math.min(Math.max(left, 10_000), RING_FOR_MS + 5_000));
        if (!quiet && isDesktop()) {
            void isWindowActive().then(front => front ? undefined : showNotification("Appel", `${incoming.from.name} vous appelle.`));
        }
        return () => {
            window.clearInterval(ring);
            window.clearTimeout(giveUp);
        };
    }, [incoming, userId]);

    const answer = async () => {
        if (!incoming) return;
        const {channelId, from} = incoming;
        setIncoming(null);
        endedByOther.current = null;
        setActive({channelId, name: from.name, outgoing: false, answered: true});
        void signal(channelId, "answered");
        router.push(`/app/messages/${encodeURIComponent(channelId)}`);
        // Could not join (microphone refused, service down): the caller is not left waiting
        if (!(await join({type: "direct", channelId, label: label(from.name)})) && activeRef.current?.channelId === channelId) {
            setActive(null);
            void signal(channelId, "ended");
        }
    };

    const decline = () => {
        if (!incoming) return;
        void signal(incoming.channelId, "declined");
        setIncoming(null);
    };

    const callOf = useCallback((channelId: string) => {
        if (active?.channelId !== channelId) return null;
        return {ringing: active.outgoing && !active.answered, answered: active.answered};
    }, [active]);

    return (
        <DirectCallContext.Provider value={{callOf, call, rejoin, hangUp}}>
            {children}
            {incoming && (
                <div role="alertdialog" aria-labelledby="incoming-call-title" aria-describedby="incoming-call-help"
                     className="pointer-events-auto fixed bottom-4 right-4 z-[60] w-[min(22rem,calc(100vw-2rem))] rounded-xl border bg-background p-4 shadow-xl animate-in fade-in slide-in-from-bottom-4">
                    <div className="flex items-center gap-3">
                        <span className="relative shrink-0">
                            <span aria-hidden className="absolute inset-0 rounded-lg bg-emerald-500/40 motion-safe:animate-ping"/>
                            <Avatar className="relative h-11 w-11 rounded-lg border">
                                <AvatarImage src={incoming.from.image || ""} alt=""/>
                                <AvatarFallback className="rounded-lg bg-primary font-bold text-primary-foreground">
                                    {incoming.from.name.slice(0, 2).toUpperCase()}
                                </AvatarFallback>
                            </Avatar>
                        </span>
                        <div className="min-w-0">
                            <p id="incoming-call-title" className="truncate font-semibold">{incoming.from.name}</p>
                            <p id="incoming-call-help" className="text-sm text-muted-foreground">vous appelle en message privé</p>
                        </div>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-2">
                        <Button variant="outline" onClick={decline}
                                className="text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300">
                            <PhoneOff/> Refuser
                        </Button>
                        <Button onClick={answer} autoFocus className="bg-emerald-600 text-white hover:bg-emerald-700">
                            <Phone/> Répondre
                        </Button>
                    </div>
                </div>
            )}
        </DirectCallContext.Provider>
    );
}
