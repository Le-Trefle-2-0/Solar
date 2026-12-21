"use client";

import {useCallback, useEffect, useRef, useState, useSyncExternalStore} from "react";
import {io, type Socket} from "socket.io-client";
import {
    ActivityError,
    applicationIdFromHost,
    ConsentNeeded,
    OpenedOnServer,
    keepSession,
    openOutside,
    ReopenNeeded,
    connectToDiscord,
    DiscordStepError,
    createActivityApi,
    toggleReaction,
    WS_PREFIX,
    type ActivityMessage,
    type ActivityState,
    type Availability,
} from "./client";
import {ChatView, ClosedView, CompactView, ConfirmClose, ConnectView, EndedView, ErrorView, LoadingView, Shell, WelcomeView} from "./views";

/**
 * The écoute inside Discord (Discord Activity). The person signs in through Discord (only their
 * id reaches Solar), then opens and follows their écoute here: messages go to Solar only, never
 * into a Discord conversation. Realtime through Solar's service, with polling as a safety net.
 *
 * Outside Discord, ?preview=connect|welcome|closed|waiting|chat|call|compact|ended shows each screen with sample data.
 */

/** Discord's small window (about 320×180 on a computer): a summary instead of the conversation. */
const COMPACT_HEIGHT = 300;
const subscribeToSize = (onChange: () => void) => {
    window.addEventListener("resize", onChange);
    return () => window.removeEventListener("resize", onChange);
};
function useCompact(): boolean {
    return useSyncExternalStore(subscribeToSize, () => window.innerHeight <= COMPACT_HEIGHT, () => false);
}

/** What the small window says of each screen. */
function compactOf(screen: Screen, ticket: {reference: string; status: string; voice: boolean} | null,
                   messages: ActivityMessage[], typing: boolean) {
    switch (screen.kind) {
        case "chat": {
            if (!ticket) return null;
            if (ticket.voice) return {reference: ticket.reference, title: "Appel proposé", line: "Le bénévole te propose de poursuivre en vocal.", pulse: true};
            if (typing) return {reference: ticket.reference, title: "Écoute en cours", line: "Le bénévole écrit…", pulse: true};
            const last = messages.at(-1);
            if (!last) {
                return {reference: ticket.reference, title: ticket.status === "waiting" ? "En attente d'un bénévole" : "Écoute en cours",
                    line: ticket.status === "waiting" ? "Un bénévole va te répondre." : null};
            }
            return {
                reference: ticket.reference,
                title: last.mine ? "Écoute en cours" : "Le bénévole t'a répondu",
                line: `${last.mine ? "Toi" : "Bénévole"} : ${last.content}`,
                pulse: !last.mine,
            };
        }
        case "error":
            return {title: screen.title, line: screen.text, tone: "error" as const};
        case "connect":
            return {title: "Connexion à Discord", line: "Agrandis l'écoute pour te connecter."};
        case "welcome":
            return {title: "Le Trèfle 2.0", line: "Agrandis l'écoute pour la commencer."};
        case "closed":
            return {title: "Permanence fermée", line: "Agrandis l'écoute pour voir la prochaine ouverture.", tone: "warning" as const};
        case "ended":
            return {title: "Écoute terminée", line: "Merci d'être venu·e en parler."};
        default:
            return {title: "Le Trèfle 2.0", line: "Connexion…"};
    }
}

type Screen =
    | {kind: "loading"; label?: string}
    | {kind: "error"; title: string; text: string; retry?: boolean; detail?: string}
    | {kind: "connect"; busy: boolean; refused: boolean; detail?: string}
    | {kind: "welcome"}
    | {kind: "closed"; availability: Availability}
    | {kind: "chat"}
    | {kind: "ended"}


/** How long « Le bénévole écrit… » stays without a new keystroke from them. */
const TYPING_SHOWN_MS = 5_000;
const POLL_MS = 5_000;

const noSubscription = () => () => undefined;

/** `preview`: the ?preview= screen, read by the page on the server (same render on both sides). */
export default function ActivityApp({preview}: {preview: string | null}) {
    // The sample data is dated from now, in the reader's time zone: drawn in the browser only
    const browser = useSyncExternalStore(noSubscription, () => true, () => false);
    if (preview !== null) return browser ? <Preview screen={preview}/> : <Shell><LoadingView/></Shell>;
    return <LiveActivity/>;
}

function LiveActivity() {
    const [api] = useState(() => createActivityApi());
    const [screen, setScreen] = useState<Screen>({kind: "loading"});
    const [state, setState] = useState<ActivityState | null>(null);
    const [messages, setMessages] = useState<ActivityMessage[]>([]);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const [confirming, setConfirming] = useState(false);
    const [waitingAhead, setWaitingAhead] = useState(0);

    /** Shows what Solar says: the écoute, or whether one can be opened. */
    const apply = useCallback((next: ActivityState) => {
        setState(next);
        if (next.ticket) {
            // An écoute still followed in private messages is brought here by start(): only the Activity shows it
            setScreen({kind: "chat"});
        } else if (next.availability && !next.availability.open) {
            setScreen({kind: "closed", availability: next.availability});
        } else {
            setScreen({kind: "welcome"});
        }
    }, []);

    const failed = useCallback((e: unknown) => {
        const code = e instanceof ActivityError ? e.code : "unavailable";
        const detail = e instanceof DiscordStepError ? e.message : e instanceof ActivityError ? `${e.status} ${e.code}` : (e as {message?: string})?.message;
        if (code === "session_expired") {
            // Forgotten, then the page again: Discord connects it anew, or says it must be reopened
            keepSession(null);
            setScreen({kind: "error", title: "Reconnexion nécessaire", text: "La connexion a expiré. Touche « Réessayer » pour reconnecter l'écoute.", retry: true, detail: "reload"});
        } else if (e instanceof ReopenNeeded) {
            setScreen({kind: "error", title: "Rouvre l'écoute", text: "Discord demande de relancer l'écoute pour te reconnecter : ferme-la puis rouvre-la depuis tes messages privés avec le bot (« Ouvrir l'écoute » ou /ecoute).", detail: e.message});
        } else if (code === "not_configured") {
            setScreen({kind: "error", title: "Bientôt disponible", text: "L'écoute dans Discord n'est pas encore activée. En attendant, tu peux écrire aux bénévoles depuis notre site."});
        } else {
            setScreen({kind: "error", title: "Connexion impossible", text: "Le service ne répond pas pour le moment. Réessaie dans un instant.", retry: true, detail});
        }
    }, []);

    /** Discord first, then Solar: `interactive` once the person pressed « Se connecter ». */
    const start = useCallback(async (interactive = false) => {
        const applicationId = applicationIdFromHost(window.location.hostname);
        if (!applicationId) {
            setScreen({kind: "error", title: "À ouvrir dans Discord", text: "Cette page s'ouvre depuis Discord : tape /ecoute dans les messages privés du Trèfle."});
            return;
        }
        try {
            const connected = await connectToDiscord(applicationId, api, {interactive});
            setScreen({kind: "loading", label: "Ouverture de ton espace…"});
            api.setSession(connected.session);
            const current = await api.state();
            // An écoute still followed in private messages (opened before they were given up): opening the
            // Activity brings it here, where Discord keeps nothing of it
            apply(current.ticket && !current.ticket.activity ? await api.open() : current);
        } catch (e) {
            if (e instanceof ReopenNeeded) {
                failed(e);
                return;
            }
            if (e instanceof OpenedOnServer) {
                setScreen({
                    kind: "error",
                    title: "L'écoute s'ouvre en privé",
                    text: "Ici, les membres du serveur voient qui lance Le Trèfle. Ouvre plutôt l'écoute dans tes messages privés avec le bot : bouton « Ouvrir l'écoute » ou /ecoute.",
                });
                return;
            }
            // Not allowed on their account yet, or refused: say why before Discord asks
            if (e instanceof ConsentNeeded) {
                console.warn("[activity] Discord authorization", e.message);
                setScreen({kind: "connect", busy: false, refused: interactive, detail: e.message});
                return;
            }
            failed(e);
        }
    }, [api, apply, failed]);

    useEffect(() => {
        void start();
    }, [start]);

    const ticket = state?.ticket ?? null;
    const channelId = ticket?.realtime.channelId ?? null;
    // The realtime credentials of the current écoute, without reconnecting on each status change
    const socketRef = useRef<Socket | null>(null);
    const compact = useCompact();
    const [volunteerTyping, setVolunteerTyping] = useState(false);
    const realtime = useRef(ticket?.realtime);
    useEffect(() => {
        realtime.current = ticket?.realtime;
    }, [ticket]);

    const loadMessages = useCallback(async () => {
        try {
            const {messages} = await api.messages();
            setMessages(messages);
            setNotice(null);
        } catch (e) {
            if (e instanceof ActivityError && e.status === 404) {
                // Closed meanwhile (by the volunteer, or elsewhere)
                setScreen({kind: "ended"});
                setState(s => (s ? {...s, ticket: null} : s));
            } else if (e instanceof ActivityError && e.code === "session_expired") {
                failed(e);
            } else {
                // Solar restarting, the network gone: the conversation stays, the next poll tries again
                setNotice("Connexion perdue, nouvelle tentative en cours…");
            }
        }
    }, [api, failed]);

    // The conversation: realtime events, and polling in case they are missed
    useEffect(() => {
        if (screen.kind !== "chat" || !channelId || !realtime.current) return;
        void loadMessages();
        const poll = setInterval(() => void loadMessages(), POLL_MS);

        let socket: Socket | null = null;
        const self = realtime.current.uid;
        let typingTimer: ReturnType<typeof setTimeout> | null = null;
        const stopTyping = () => {
            if (typingTimer) clearTimeout(typingTimer);
            typingTimer = null;
            setVolunteerTyping(false);
        };
        try {
            socket = io({
                path: `${WS_PREFIX}/socket.io/`,
                transports: ["websocket"],
                auth: {guest: realtime.current},
                reconnectionDelayMax: 15_000,
            });
            socket.on("connect", () => socket?.emit("listen", {id: channelId}));
            socket.on("message", (m: {channel?: {id?: string}; author?: {id?: string}}) => {
                if (m?.channel?.id !== channelId) return;
                // Their message is here: no longer « en train d'écrire »
                if (m.author?.id !== self) stopTyping();
                void loadMessages();
            });
            // A volunteer writing (never the person's own keystrokes, echoed by nobody but kept apart all the same)
            socket.on("typingIndicator", (e: {id?: string; user?: {id?: string}}) => {
                if (e?.id !== channelId || !e.user?.id || e.user.id === self || e.user.id === "guest") return;
                setVolunteerTyping(true);
                if (typingTimer) clearTimeout(typingTimer);
                typingTimer = setTimeout(stopTyping, TYPING_SHOWN_MS);
            });
            socketRef.current = socket;
            // A volunteer's reaction: this room's events only reach this écoute
            socket.on("reactionAdd", () => void loadMessages());
            // A message rewritten or taken back (here or on another device of the person)
            socket.on("messageEdit", () => void loadMessages());
            socket.on("messageDelete", () => void loadMessages());
            socket.on("reactionRemove", () => void loadMessages());
            // The volunteer starts or ends a call
            socket.on("ticketVoice", (e: {channelId?: string; voice?: boolean}) => {
                if (e?.channelId !== channelId) return;
                setState(s => (s?.ticket ? {...s, ticket: {...s.ticket, voice: !!e.voice}} : s));
            });
            socket.on("ticketStatusUpdate", (e: {channelId?: string; statusName?: string}) => {
                if (e?.channelId && e.channelId !== channelId) return;
                if (e?.statusName === "closed" || e?.statusName === "commented") {
                    setScreen({kind: "ended"});
                    setState(s => (s ? {...s, ticket: null} : s));
                } else if (e?.statusName) {
                    setState(s => (s?.ticket ? {...s, ticket: {...s.ticket, status: e.statusName!}} : s));
                }
            });
        } catch {
            // Polling only
        }
        return () => {
            clearInterval(poll);
            stopTyping();
            socketRef.current = null;
            socket?.disconnect();
        };
    }, [screen.kind, channelId, loadMessages]);

    /** The person is writing: told to the volunteer at most every 1.5 s, as Solar's chat does. */
    const lastTypingSent = useRef(0);
    const typing = useCallback(() => {
        const now = Date.now();
        if (!channelId || now - lastTypingSent.current < 1500) return;
        lastTypingSent.current = now;
        socketRef.current?.emit("typing", {id: channelId});
    }, [channelId]);

    const open = async () => {
        setBusy(true);
        try {
            const opened = await api.open();
            setWaitingAhead(opened.waitingAhead ?? 0);
            apply(opened);
        } catch (e) {
            if (e instanceof ActivityError && e.code === "permanence_closed") {
                const availability = (e.body as {availability?: Availability} | null)?.availability;
                setScreen({kind: "closed", availability: availability ?? {open: false}});
            } else {
                failed(e);
            }
        } finally {
            setBusy(false);
        }
    };

    const send = async (content: string, replyTo: number | null) => {
        try {
            const {message} = await api.send(content, replyTo);
            const answered = replyTo !== null ? messages.find(m => m.id === replyTo) : undefined;
            const shown = {...message, replyTo: answered ? {id: answered.id, mine: answered.mine, content: answered.content.slice(0, 160)} : null};
            setMessages(list => (list.some(m => m.id === message.id) ? list : [...list, shown]));
            setNotice(null);
            return true;
        } catch (e) {
            if (e instanceof ActivityError && e.code === "ticket_closed") {
                setScreen({kind: "ended"});
                return false;
            }
            setNotice("Ton message n'a pas pu être envoyé. Réessaie dans un instant.");
            return false;
        }
    };

    const editMessage = async (messageId: number, content: string) => {
        try {
            const {content: saved} = await api.edit(messageId, content);
            setMessages(list => list.map(m => (m.id === messageId ? {...m, content: saved, edited: true} : m)));
            setNotice(null);
            return true;
        } catch {
            setNotice("Ton message n'a pas pu être modifié. Réessaie dans un instant.");
            return false;
        }
    };

    const joinCall = async () => {
        try {
            const {url} = await api.call();
            if (!await openOutside(url)) setNotice("L'appel n'a pas pu s'ouvrir. Réessaie, ou demande le lien au bénévole.");
        } catch (e) {
            if (e instanceof ActivityError && e.code === "no_call") {
                setState(s => (s?.ticket ? {...s, ticket: {...s.ticket, voice: false}} : s));
                setNotice("L'appel est terminé.");
            } else {
                setNotice("L'appel n'a pas pu s'ouvrir. Réessaie dans un instant.");
            }
        }
    };

    const deleteMessage = (messageId: number) => {
        setMessages(list => list.filter(m => m.id !== messageId));
        api.remove(messageId).catch(() => {
            // Put back what the server has
            void loadMessages();
            setNotice("Ton message n'a pas pu être supprimé.");
        });
    };

    const react = (messageId: number, emoji: string, added: boolean) => {
        setMessages(list => toggleReaction(list, messageId, emoji, added));
        api.react(messageId, emoji, added).catch(() => {
            // Put back what the server has
            void loadMessages();
            setNotice("Ta réaction n'a pas pu être enregistrée.");
        });
    };

    const close = async () => {
        setConfirming(false);
        try {
            await api.close();
        } catch {
            // Already closed: same outcome
        }
        setMessages([]);
        setState(s => (s ? {...s, ticket: null} : s));
        setScreen({kind: "ended"});
    };

    const restart = async () => {
        setScreen({kind: "loading", label: "Un instant…"});
        try {
            apply(await api.state());
        } catch (e) {
            failed(e);
        }
    };

    // Discord's small window: where the écoute stands, nothing more
    const summary = compact ? compactOf(screen, ticket, messages, volunteerTyping) : null;
    if (summary) return <CompactView {...summary}/>;

    return (
        <Shell>
            {screen.kind === "loading" && <LoadingView label={screen.label}/>}
            {screen.kind === "error" && <ErrorView title={screen.title} text={screen.text} detail={screen.detail} onRetry={screen.retry ? () => {
                // Discord's handshake and authorization are given once per page: when they are what failed
                // (or Solar's session is gone), load the page again; otherwise the connection made is reused
                if (screen.detail?.startsWith("sdk:") || screen.detail === "reload") {
                    window.location.reload();
                    return;
                }
                setScreen({kind: "loading"});
                void start();
            } : undefined}/>}
            {screen.kind === "connect" && <ConnectView busy={screen.busy} refused={screen.refused} detail={screen.detail} onConnect={() => {
                setScreen({kind: "connect", busy: true, refused: false});
                void start(true);
            }}/>}
            {screen.kind === "welcome" && <WelcomeView onStart={() => void open()} busy={busy} waitingAhead={waitingAhead}/>}
            {screen.kind === "closed" && <ClosedView availability={screen.availability}/>}
            {screen.kind === "ended" && <EndedView canRestart onRestart={() => void restart()}/>}
            {screen.kind === "chat" && ticket && (
                <ChatView
                    reference={ticket.reference}
                    status={ticket.status}
                    messages={messages}
                    onSend={send}
                    onReact={react}
                    onEdit={editMessage}
                    onDelete={deleteMessage}
                    call={ticket.voice}
                    onJoinCall={joinCall}
                    onClose={() => setConfirming(true)}
                    notice={notice}
                    typing={volunteerTyping}
                    onTyping={typing}
                />
            )}
            {confirming && <ConfirmClose onConfirm={() => void close()} onCancel={() => setConfirming(false)}/>}
        </Shell>
    );
}

// ---- Preview (outside Discord, sample data, no network) ----

const minutesAgo = (m: number) => Date.now() - m * 60_000;

const SAMPLE: ActivityMessage[] = [
    {id: 1, mine: true, content: "Bonsoir… je ne sais pas trop par où commencer.", timestamp: minutesAgo(14)},
    {id: 2, mine: true, content: "Ça fait quelques semaines que je dors très mal et que je n'arrive plus à voir mes amis.", timestamp: minutesAgo(13)},
    {id: 3, mine: false, content: "Bonsoir, merci d'être venu·e en parler. Je suis là pour t'écouter, prends ton temps.", timestamp: minutesAgo(9),
        reactions: [{emoji: "🙏", count: 1, mine: true}]},
    {id: 4, mine: false, content: "Qu'est-ce qui te pèse le plus en ce moment ?", timestamp: minutesAgo(9)},
    {id: 5, mine: true, content: "Je crois que c'est de me sentir seul·e, même entouré·e.", timestamp: minutesAgo(6),
        replyTo: {id: 4, mine: false, content: "Qu'est-ce qui te pèse le plus en ce moment ?"}},
];

function Preview({screen}: {screen: string}) {
    const [messages, setMessages] = useState<ActivityMessage[]>(screen === "waiting" ? SAMPLE.slice(0, 2) : SAMPLE);
    const [confirming, setConfirming] = useState(false);
    const [availability] = useState<Availability>(() => {
        const next = new Date(Date.now() + 2 * 24 * 3600_000);
        next.setHours(20, 0, 0, 0);
        return {open: false, nextOpening: {start: next.toISOString(), end: next.toISOString()}};
    });
    const send = async (content: string, replyTo: number | null) => {
        const answered = messages.find(m => m.id === replyTo);
        setMessages(list => [...list, {
            id: Date.now(), mine: true, content, timestamp: Date.now(), reactions: [],
            replyTo: answered ? {id: answered.id, mine: answered.mine, content: answered.content} : null,
        }]);
        return true;
    };
    if (screen === "compact") {
        return <CompactView reference="00042" title="Le bénévole t'a répondu" line={`Bénévole : ${SAMPLE[3].content}`} pulse/>;
    }
    return (
        <Shell>
            {screen === "loading" && <LoadingView/>}
            {(screen === "welcome" || screen === "") && <WelcomeView onStart={() => undefined}/>}
            {screen === "connect" && <ConnectView onConnect={() => undefined} busy={false} refused={false}/>}
            {screen === "closed" && <ClosedView availability={availability}/>}
            {screen === "ended" && <EndedView canRestart onRestart={() => undefined}/>}
            {screen === "error" && <ErrorView title="Connexion impossible" text="Le service ne répond pas pour le moment. Réessaie dans un instant." onRetry={() => undefined}/>}
            {(screen === "chat" || screen === "waiting" || screen === "call") && (
                <ChatView reference="00042" status={screen === "waiting" ? "waiting" : "started"} messages={messages} onSend={send}
                          onReact={(id, emoji, added) => setMessages(list => toggleReaction(list, id, emoji, added))}
                          onEdit={async (id, content) => {
                              setMessages(list => list.map(m => (m.id === id ? {...m, content, edited: true} : m)));
                              return true;
                          }}
                          onDelete={id => setMessages(list => list.filter(m => m.id !== id))}
                          call={screen === "call"}
                          onJoinCall={async () => undefined}
                          onClose={() => setConfirming(true)}/>
            )}
            {confirming && <ConfirmClose onConfirm={() => setConfirming(false)} onCancel={() => setConfirming(false)}/>}
        </Shell>
    );
}
