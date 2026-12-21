"use client";
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useConfirm} from "@/components/ui/confirm-dialog";
import {createPortal} from 'react-dom';
import {CalendarClock, EyeOff, Heart, Lock, LogOut, MessageCircle, Send, WifiOff, X} from 'lucide-react';
import {apiFetch as rawApiFetch} from '@/lib/api';
import {DISCORD_INVITE_URL} from '@/lib/analytics/google-ads';
import {io, Socket} from 'socket.io-client';
import {usePathname} from "next/navigation";
import {isPublicPage} from "@/lib/public-pages";
import {holdGoogleAdsForChat} from "@/lib/analytics/google-ads";
import {FeedbackForm} from "@/components/feedback-form";
import {VisitorCall} from "@/components/voice/visitor-call";
import {solvePow} from "@/lib/pow";
import {cn} from "@/lib/utils";
import {browserServiceUrl} from "@/lib/service-url";

type Msg = {
    id: number;
    author: { id: string; name: string; image: string | null; role: string | null };
    content: string;
    timestamp: number;
};

const CLOSED_MESSAGE = "L'écoute a été fermée par le bénévole.";

/** A request to Solar that takes longer than this is given up: the visitor is told, not left waiting */
const REQUEST_TIMEOUT_MS = 12_000;
/** While Solar does not answer, it is asked again this often */
const RETRY_MS = 15_000;
/** The live connection may drop this long (a phone changing network) before the visitor is told */
const DROP_GRACE_MS = 8_000;

/**
 * Solar itself does not answer: no network reply, too slow, or a server error (5xx, a proxy's
 * error page). A refusal with a reason (closed, busy, expired) is an answer, not an outage.
 */
function isOutage(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const e = err as {name?: string; status?: number};
    if (e.name === 'TypeError' || e.name === 'TimeoutError' || e.name === 'AbortError') return true;
    return typeof e.status === 'number' && e.status >= 500;
}

/** Every call of the widget, with a time limit */
const apiFetch = (path: string, init: RequestInit = {}) =>
    rawApiFetch(path, {...init, signal: init.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS)});
const isEnded = (status: string) => status === 'closed' || status === 'commented';

/** Where the conversation stands, in the visitor's words. */
function statusLine(status: string): {text: string; tone: 'wait' | 'live' | 'done'} {
    if (isEnded(status)) return {text: 'Écoute terminée', tone: 'done'};
    if (status === 'started') return {text: 'Un bénévole vous répond', tone: 'live'};
    return {text: "En attente d'un bénévole", tone: 'wait'};
}

// disabled: the widget is switched off in Solar's settings, whatever the planning says
type Availability = {open: true; closesAt: string} | {open: false; nextOpening: {start: string; end: string} | null; disabled?: boolean; paused?: boolean};

/** The visitor's écoute, as /v1/widget/session returns it (or why there is none). */
type Session = {channelId: string; ticketId: number; creds: any; status?: string; error?: string};

/** "jeudi 27 novembre à 20:00" */
const formatOpening = (iso: string) => new Date(iso).toLocaleString('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
});

export default function ChatWidget() {
    const [confirm, confirmDialog] = useConfirm();
    const pathname = usePathname();
    const [open, setOpen] = useState(false);
    const [consented, setConsented] = useState<boolean>(false);
    const [channelId, setChannelId] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [messages, setMessages] = useState<Msg[]>([]);
    const [input, setInput] = useState('');
    const pollRef = useRef<NodeJS.Timeout | null>(null);
    const [portalEl, setPortalEl] = useState<HTMLElement | null>(null);
    const [visitorUserId, setVisitorUserId] = useState<string | null>(null);
    const [visitorCreds, setVisitorCreds] = useState<any>(null);
    const [socket, setSocket] = useState<Socket | null>(null);
    const [wsConnected, setWsConnected] = useState(false);
    const [ticketStatus, setTicketStatus] = useState<string>('waiting');
    const [ticketId, setTicketId] = useState<number | null>(null);
    /** The volunteer switched this ticket to voice. */
    const [voice, setVoice] = useState(false);
    /** New écoutes can only be opened while a permanence is running. */
    const [availability, setAvailability] = useState<Availability | null>(null);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    // Keyboard focus: into the window when it opens, kept inside it, back to the button when it closes
    const dialogRef = useRef<HTMLDivElement>(null);
    const launcherRef = useRef<HTMLButtonElement>(null);
    const wasOpen = useRef(false);
    /** What went wrong with the last action, read out to the visitor (sending, closing). */
    const [actionError, setActionError] = useState<string | null>(null);
    /** Solar does not answer (#341): before a conversation, a page saying so; during one, a notice */
    const [outage, setOutage] = useState(false);
    /** Bumped while Solar does not answer, to try again */
    const [retryTick, setRetryTick] = useState(0);
    /** The last time the conversation heard from Solar (a poll, the live connection) */
    const lastHeardRef = useRef(0);
    useEffect(() => {
        lastHeardRef.current = Date.now();
    }, []);
    const heard = useCallback(() => {
        lastHeardRef.current = Date.now();
        setOutage(false);
    }, []);

    // No Google Ads tag around a conversation: put on hold for the rest of the page's life
    useEffect(() => {
        if (open || channelId) holdGoogleAdsForChat();
    }, [open, channelId]);

    /**
     * The écoute this window is attached to, asked for once. The effect below runs again as the
     * connection settles (socket, connected, visitor id): without this, each run asked the server
     * again, and where the session cookie is not kept (the page and the API on different sites)
     * every request opened a new écoute.
     */
    const sessionRef = useRef<Promise<Session | null> | null>(null);

    const clearLocalStorage = useCallback(() => {
        try {
            localStorage.removeItem('widget_user_id');
            localStorage.removeItem('widget_visitor_name');
            localStorage.removeItem('widget_consent');
            localStorage.removeItem('widget_channel_id');
        } catch {
        }
    }, []);

    const resetState = useCallback(() => {
        setConsented(false);
        setChannelId(null);
        setMessages([]);
        setTicketStatus('waiting');
        setVisitorUserId(null);
        setVoice(false);
        sessionRef.current = null;
    }, []);

    const scrollToBottom = useCallback(() => {
        messagesEndRef.current?.scrollIntoView({behavior: "smooth"});
    }, []);

    useEffect(() => {
        if (open && consented) scrollToBottom();
    }, [messages, open, consented, voice, scrollToBottom]);

    // Render outside of any transformed/overflow-hidden containers
    useEffect(() => {
        const el = document.getElementById('chat-widget-portal') || document.createElement('div');
        if (!el.id) {
            el.id = 'chat-widget-portal';
            el.style.position = 'fixed';
            el.style.top = '0';
            el.style.left = '0';
            el.style.width = '100%';
            el.style.height = '100%';
            el.style.pointerEvents = 'none';
            el.style.zIndex = '99999';
            document.body.appendChild(el);
        }
        setPortalEl(el);
        try {
            const saved = localStorage.getItem('widget_user_id');
            if (saved) setVisitorUserId(saved);
            if (localStorage.getItem('widget_consent') === '1') setConsented(true);
        } catch {
        }
        return () => {
            try {
                document.body.removeChild(el);
            } catch {
            }
        };
    }, []);

    // Close with Escape
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    const loadMessages = useCallback(async (cid: string) => {
        try {
            const data = await apiFetch(`/v1/messages/widget/${cid}?limit=60`);
            setMessages(data || []);
            heard();
        } catch (err) {
            // A poll that fails now and then says nothing; Solar silent for a while does
            if (isOutage(err) && Date.now() - lastHeardRef.current > DROP_GRACE_MS) setOutage(true);
        }
    }, [heard]);

    const loadTicketStatus = useCallback(async () => {
        try {
            const data = await apiFetch('/v1/widget/status');
            if (data?.success && data?.ticket) {
                if (data.ticket.statusName) setTicketStatus(data.ticket.statusName);
                if (data.ticket.id) setTicketId(data.ticket.id);
                setVoice(!!data.ticket.voice);
            }
        } catch {
            // silent
        }
    }, []);

    const loadAvailability = useCallback(async () => {
        try {
            setAvailability(await apiFetch('/v1/widget/availability'));
            heard();
        } catch (err) {
            setAvailability(null);
            if (isOutage(err)) setOutage(true);
        }
    }, [heard]);

    // While the window shows the consent (or closed) step, keep the opening state current
    useEffect(() => {
        if (!open || consented) return;
        loadAvailability();
        const id = setInterval(loadAvailability, outage ? RETRY_MS : 60_000);
        return () => clearInterval(id);
    }, [open, consented, loadAvailability, outage]);

    // A conversation that could not start because Solar did not answer: asked again on its own
    useEffect(() => {
        if (!open || !consented || channelId || !outage) return;
        const id = setInterval(() => setRetryTick(t => t + 1), RETRY_MS);
        return () => clearInterval(id);
    }, [open, consented, channelId, outage]);

    // Public chat session: ensures a ticket, sets cookies, returns WS guest credentials
    const initSession = useCallback(async (name?: string, forceNew = false): Promise<Session | null> => {
        try {
            const openSession = (pow?: object) => apiFetch('/v1/widget/session', {
                method: 'POST',
                body: JSON.stringify({name, forceNew, pow})
            });
            const res = await openSession().catch(async (err) => {
                if (err.message !== 'pow_required') throw err;
                return openSession(await solvePow(await apiFetch('/v1/widget/challenge')));
            });
            const cid = res?.channelId;
            if (cid) {
                try {
                    localStorage.setItem('widget_channel_id', cid);
                } catch {
                }
                loadMessages(cid);
                loadTicketStatus();
            }
            heard();
            return cid && res?.credentials
                ? {channelId: cid, ticketId: res.ticketId, creds: res.credentials, status: res.status}
                : {channelId: '', ticketId: 0, creds: null};
        } catch (err: any) {
            if (isOutage(err)) {
                setOutage(true);
                return null;
            }
            if (err.message === 'session_expired') return {channelId: '', ticketId: 0, creds: null, error: 'session_expired'};
            if (err.message === 'too_many_ecoutes') return {channelId: '', ticketId: 0, creds: null, error: 'busy'};
            if (err.message === 'permanence_closed' || err.message === 'widget_disabled') {
                return {channelId: '', ticketId: 0, creds: null, error: 'permanence_closed'};
            }
            return null;
        }
    }, [loadMessages, loadTicketStatus, heard]);

    const startPolling = useCallback((cid: string) => {
        if (pollRef.current) return;
        pollRef.current = setInterval(() => loadMessages(cid), 3000);
    }, [loadMessages]);

    const stopPolling = useCallback(() => {
        if (pollRef.current) {
            clearInterval(pollRef.current);
            pollRef.current = null;
        }
    }, []);

    useEffect(() => {
        if (!open) {
            stopPolling();
            if (socket) {
                try {
                    socket.disconnect();
                } catch {
                }
                setSocket(null);
                setWsConnected(false);
            }
            return;
        }
        if (socket && wsConnected) return;

        (async () => {
            setLoading(true);
            if (!consented) {
                setLoading(false);
                return;
            }
            sessionRef.current ??= initSession();
            const session = await sessionRef.current;
            if (!session) {
                // Nothing was opened: Solar did not answer (the unavailable page, asked again on its
                // own) or something else went wrong; the next run asks again
                sessionRef.current = null;
                setActionError("La conversation n'a pas pu démarrer. Vérifiez votre connexion : nous réessayons dans un instant.");
                setLoading(false);
                return;
            }
            if (session.error === 'busy') {
                // Too many écoutes waiting, or opened from this connection in the last hour
                sessionRef.current = null;
                setActionError("Beaucoup de personnes attendent déjà un·e bénévole : réessayez dans quelques minutes. En cas d'urgence, appelez le 15 ; le 3114 répond jour et nuit.");
                setLoading(false);
                return;
            }
            if (session.error === 'session_expired' || session.error === 'permanence_closed') {
                // No écoute to resume; when the service is closed the closed step is shown
                clearLocalStorage();
                resetState();
                if (session.error === 'permanence_closed') await loadAvailability();
                setLoading(false);
                return;
            }
            const {channelId: cid, creds, status, ticketId: tId} = session;
            if (cid) setActionError(null);
            setVisitorCreds(creds);
            if (status) setTicketStatus(status);
            if (tId) setTicketId(tId);
            if (creds?.uid) {
                setVisitorUserId(creds.uid);
                try {
                    localStorage.setItem('widget_user_id', creds.uid);
                } catch {
                }
            }
            if (cid) {
                setChannelId(cid);
                await loadMessages(cid);
                await loadTicketStatus();

                if (!socket && creds?.channelId && creds.uid && creds.exp && creds.sig) {
                    try {
                        const envUrl = browserServiceUrl(process.env.NEXT_PUBLIC_WS_URL) || undefined;
                        let base = envUrl || window.location.origin;
                        const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
                        if (!envUrl && isLocal) base = 'http://localhost:5000';
                        if (base.startsWith('ws://')) base = 'http://' + base.slice('ws://'.length);
                        if (base.startsWith('wss://')) base = 'https://' + base.slice('wss://'.length);

                        const s = io(base, {
                            path: '/socket.io/',
                            auth: {guest: creds},
                            withCredentials: true,
                            reconnection: true,
                            transports: ['websocket', 'polling'],
                        });
                        s.on('connect', () => {
                            setWsConnected(true);
                            heard();
                            s.emit('listen', {id: cid});
                            // What was said while the connection was down
                            loadMessages(cid);
                        });
                        s.on('disconnect', () => setWsConnected(false));
                        s.on('ticketStatusUpdate', (data: any) => {
                            if (data?.channelId !== cid || !data?.statusName) return;
                            setTicketStatus(data.statusName);
                            if (isEnded(data.statusName)) {
                                setMessages((prev) => {
                                    if (prev.some(m => (m.author?.id === 'système' || m.author?.id === 'system') && m.content === CLOSED_MESSAGE)) return prev;
                                    return [...prev, {
                                        id: Math.floor(Math.random() * 1e9),
                                        author: {id: 'système', name: 'Système', image: null, role: null},
                                        content: CLOSED_MESSAGE,
                                        timestamp: Date.now(),
                                    }];
                                });
                            }
                        });
                        // The volunteer proposes to continue by voice, or ends the call (card removed)
                        s.on('ticketVoice', (data: any) => {
                            if (data?.channelId === cid) setVoice(data.voice !== false);
                        });
                        s.on('message', (data: any) => {
                            if (!data?.channel?.id || data.channel.id !== cid) return;
                            heard();
                            setMessages((prev) => {
                                if (data.id && prev.some((m) => m.id === data.id)) return prev;
                                let uidToCompare = visitorUserId || creds?.uid;
                                if (!uidToCompare) uidToCompare = localStorage.getItem('widget_user_id');
                                const isMe = (uidToCompare && data.author?.id === uidToCompare) || data.author?.name === 'Moi' || data.author?.name === 'Utilisateur';
                                return [...prev, {
                                    id: data.id ?? Math.floor(Math.random() * 1e9),
                                    author: data.author ? {
                                        ...data.author,
                                        name: isMe ? 'Moi' : 'Bénévole Écoutant',
                                        image: null,
                                    } : data.author,
                                    content: data.content,
                                    timestamp: data.timestamp || Date.now(),
                                }].sort((a, b) => a.timestamp - b.timestamp);
                            });
                        });
                        setSocket(s);
                    } catch (e) {
                        console.error('[widget] WS connection error:', e);
                    }
                }
                startPolling(cid);
            }
            setLoading(false);
        })();
        return () => stopPolling();
    }, [open, consented, initSession, loadMessages, loadTicketStatus, startPolling, stopPolling, socket, wsConnected, clearLocalStorage, resetState, visitorUserId, loadAvailability, retryTick, heard]);

    const handleCloseTicket = useCallback(async () => {
        if (!channelId) return;
        if (!await confirm({
            title: 'Terminer cette écoute ?',
            description: 'La conversation sera close. Vous pourrez en commencer une nouvelle ensuite.',
            action: 'Terminer',
            cancel: 'Continuer',
        })) return;
        setActionError(null);
        try {
            const res = await apiFetch('/v1/widget/close', {method: 'POST'});
            if (res.success) setTicketStatus('closed');
            else setActionError("L'écoute n'a pas pu être terminée. Réessayez dans un instant.");
        } catch (e) {
            console.error('[widget] Error closing ticket:', e);
            setActionError("L'écoute n'a pas pu être terminée. Réessayez dans un instant.");
        }
    }, [channelId, confirm]);

    const handleSend = useCallback(async () => {
        const text = input.trim();
        if (!text || isEnded(ticketStatus)) return;
        // No écoute behind the window (it could not be started): say so rather than do nothing
        if (!channelId) {
            setActionError("La conversation n'a pas pu démarrer. Vérifiez votre connexion, puis fermez et rouvrez cette fenêtre.");
            return;
        }
        setActionError(null);
        try {
            const data = await apiFetch(`/v1/messages/widget/${channelId}`, {
                method: 'POST',
                body: JSON.stringify({content: text}),
            });
            const uid: string | undefined = data?.message?.userId || data?.message?.userID || data?.message?.author?.id;
            if (uid && uid !== visitorUserId) {
                setVisitorUserId(uid);
                try {
                    localStorage.setItem('widget_user_id', uid);
                } catch {
                }
            }
            setMessages((prev) => {
                const mid = data?.message?.id;
                if (mid && prev.some(m => m.id === mid)) return prev;
                return [...prev, {
                    id: mid ?? Math.floor(Math.random() * 1e9),
                    author: {id: uid || visitorUserId || visitorCreds?.uid || 'guest', name: 'Moi', image: null, role: null},
                    content: text,
                    timestamp: Date.now(),
                }].sort((a, b) => a.timestamp - b.timestamp);
            });
            setInput('');
            if (!wsConnected) await loadMessages(channelId);
        } catch (err: any) {
            // Switched off during the écoute: nothing can be sent any more, show the closed step
            if (err?.message === 'widget_disabled') {
                clearLocalStorage();
                resetState();
                await loadAvailability();
                return;
            }
            // The text stays in the field: nothing written is lost
            if (isOutage(err)) setOutage(true);
            setActionError(isOutage(err)
                ? "Votre message n'est pas parti : le service ne répond pas pour le moment. Il reste dans le champ, renvoyez-le dans un instant."
                : "Votre message n'a pas pu être envoyé. Vérifiez votre connexion et réessayez.");
        }
    }, [channelId, input, ticketStatus, loadMessages, visitorUserId, visitorCreds, wsConnected, clearLocalStorage, resetState, loadAvailability]);

    const openNewTicket = useCallback(async () => {
        setLoading(true);
        clearLocalStorage();
        resetState();
        const session = await initSession("Utilisateur", true);
        // Nothing opened (#234): say so instead of an empty conversation
        if (!session) setActionError("La nouvelle écoute n'a pas pu s'ouvrir. Réessayez dans un instant.");
        else if (session.error === 'busy') setActionError("Beaucoup de personnes attendent déjà un·e bénévole : réessayez dans quelques minutes. En cas d'urgence, appelez le 15 ; le 3114 répond jour et nuit.");
        // The window then attaches to this écoute, without asking for another
        if (session?.channelId) sessionRef.current = Promise.resolve(session);
        if (session?.error === 'permanence_closed') await loadAvailability();
        if (session?.channelId) {
            setConsented(true);
            setChannelId(session.channelId);
            setVisitorCreds(session.creds);
            setTicketStatus(session.status || 'waiting');
            setTicketId(session.ticketId || null);
            await loadMessages(session.channelId);
        }
        setLoading(false);
    }, [clearLocalStorage, resetState, initSession, loadMessages, loadAvailability]);

    const getVoiceToken = useCallback(async () => {
        const res = await apiFetch('/v1/widget/voice', {method: 'POST'});
        return res.token;
    }, []);

    const isMine = (m: Msg) => {
        let uid = visitorUserId || visitorCreds?.uid;
        if (!uid && typeof window !== 'undefined') uid = localStorage.getItem('widget_user_id');
        return (uid && m.author?.id === uid) || m.author?.name === 'Moi' || m.author?.name === 'Utilisateur';
    };
    const isSystem = (m: Msg) => m.author?.id === 'system' || m.author?.id === 'système';

    const line = statusLine(ticketStatus);
    const ended = isEnded(ticketStatus);

    useEffect(() => {
        if (open) {
            wasOpen.current = true;
            // The message field once the conversation is open, otherwise the window itself
            const target = dialogRef.current?.querySelector<HTMLElement>('#widget-input') ?? dialogRef.current;
            target?.focus();
        } else if (wasOpen.current) {
            wasOpen.current = false;
            launcherRef.current?.focus();
        }
    }, [open, consented]);

    /** Escape closes the window; Tab and Shift+Tab stay inside it (it is modal). */
    const onDialogKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key === 'Escape') {
            e.stopPropagation();
            setOpen(false);
            if (ended) resetState();
            return;
        }
        if (e.key !== 'Tab' || !dialogRef.current) return;
        const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )).filter(el => el.offsetParent !== null);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        }
    };

    const ui = (
        <>
            {confirmDialog}
            {open && (
                <div
                    className="fixed inset-0 z-[9998] bg-black/30 pointer-events-auto"
                    aria-hidden="true"
                    onClick={() => setOpen(false)}
                />
            )}

            {!open && (
                <button
                    ref={launcherRef}
                    aria-label="Parler à un bénévole écoutant"
                    aria-haspopup="dialog"
                    onClick={() => setOpen(true)}
                    // At rest only the icon; hovering or focusing it reveals the label
                    className="group fixed bottom-5 right-5 z-50 flex h-14 cursor-pointer items-center rounded-full bg-primary px-4 text-primary-foreground shadow-lg pointer-events-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                >
                    <MessageCircle className="size-6 shrink-0" aria-hidden="true"/>
                    <span
                        aria-hidden="true"
                        className="max-w-0 overflow-hidden whitespace-nowrap text-sm font-medium opacity-0 transition-all duration-300 ease-out group-hover:ml-2 group-hover:max-w-56 group-hover:opacity-100 group-focus-visible:ml-2 group-focus-visible:max-w-56 group-focus-visible:opacity-100 motion-reduce:transition-none"
                    >
                        Parler à un bénévole écoutant
                    </span>
                </button>
            )}

            {open && (
                <div
                    ref={dialogRef}
                    tabIndex={-1}
                    onKeyDown={onDialogKeyDown}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="widget-title"
                    className="fixed inset-0 z-[10000] flex flex-col overflow-hidden bg-background pointer-events-auto sm:inset-auto sm:bottom-5 sm:right-5 sm:h-[min(80vh,760px)] sm:w-[440px] sm:rounded-3xl sm:border sm:shadow-2xl"
                >
                    {/* Header: who you are talking to, and where the conversation stands */}
                    <header className="flex items-center justify-between gap-3 border-b px-5 py-4">
                        <div className="min-w-0">
                            <h2 id="widget-title" className="text-base font-semibold leading-tight">Écoute</h2>
                            {consented ? (
                                <p className="mt-0.5 flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
                                    <span aria-hidden="true" className={cn(
                                        "size-2 shrink-0 rounded-full",
                                        line.tone === 'live' && "bg-emerald-500",
                                        line.tone === 'wait' && "bg-amber-400",
                                        line.tone === 'done' && "bg-muted-foreground/40",
                                    )}/>
                                    {line.text}
                                </p>
                            ) : (
                                <p className="mt-0.5 text-sm text-muted-foreground">
                                    {availability && !availability.open ? "Fermé pour le moment" : "Confidentiel et anonyme"}
                                </p>
                            )}
                        </div>
                        <div className="flex items-center gap-1">
                            {consented && !ended && (
                                <button
                                    onClick={handleCloseTicket}
                                    className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                >
                                    <LogOut className="size-3.5" aria-hidden="true"/>
                                    Terminer
                                </button>
                            )}
                            <button
                                onClick={() => {
                                    setOpen(false);
                                    if (ended) resetState();
                                }}
                                aria-label="Fermer la fenêtre"
                                className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                                <X className="size-5" aria-hidden="true"/>
                            </button>
                        </div>
                    </header>

                    {outage && !channelId ? (
                        /* Solar does not answer (#341): never an error or an endless wait */
                        <div className="flex flex-1 flex-col overflow-y-auto px-6 py-6" role="status">
                            <WifiOff className="size-8 text-primary" aria-hidden="true"/>
                            <h3 className="mt-4 text-xl font-semibold leading-snug">
                                Le service est momentanément indisponible.
                            </h3>
                            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                                Nous ne pouvons pas vous mettre en relation avec un bénévole pour l&apos;instant.
                                Cette fenêtre réessaie toute seule : vous pouvez la laisser ouverte.
                            </p>
                            <div className="mt-6 rounded-2xl border border-primary/30 bg-primary/10 px-4 py-3 text-sm leading-relaxed">
                                Vous pouvez aussi nous écrire sur{" "}
                                <a href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-2">
                                    notre serveur Discord
                                    <span className="sr-only"> (s&apos;ouvre dans un nouvel onglet)</span>
                                </a>.
                            </div>
                            <p className="mt-6 text-sm leading-relaxed text-muted-foreground">
                                En cas de danger immédiat, appelez le 112. Pour parler à quelqu&apos;un tout de suite,
                                le 3114 (prévention du suicide) répond jour et nuit, gratuitement.
                            </p>
                            <button
                                onClick={() => setOpen(false)}
                                className="mt-auto rounded-xl px-6 py-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                                Fermer
                            </button>
                        </div>
                    ) : !consented && availability && !availability.open ? (
                        /* No permanence running: nobody can answer, so no écoute is opened */
                        <div className="flex flex-1 flex-col overflow-y-auto px-6 py-6">
                            <CalendarClock className="size-8 text-primary" aria-hidden="true"/>
                            <h3 className="mt-4 text-xl font-semibold leading-snug">
                                {availability.disabled
                                    ? "Les écoutes en ligne sont suspendues pour le moment."
                                    : availability.paused
                                        ? <>Les bénévoles sont tous occupés pour le moment.</>
                                        : <>Aucun bénévole n&apos;est disponible pour le moment.</>}
                            </h3>
                            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                                {availability.disabled
                                    ? "Vous ne pouvez pas écrire aux bénévoles depuis ce site en ce moment. Revenez un peu plus tard."
                                    : availability.paused
                                        ? <>La permanence est en cours, mais l&apos;équipe ne peut pas prendre de nouvelle écoute pour l&apos;instant. Réessayez dans quelques minutes.</>
                                    : <>Les bénévoles vous écoutent pendant les permanences. Vous pourrez écrire ici
                                        dès le début de la prochaine.</>}
                            </p>
                            {!availability.disabled && !availability.paused && <div className="mt-6 rounded-2xl border border-primary/30 bg-primary/10 px-4 py-3">
                                {availability.nextOpening ? (
                                    <>
                                        <p className="text-sm text-muted-foreground">Prochaine permanence</p>
                                        <p className="mt-0.5 font-semibold first-letter:uppercase">
                                            {formatOpening(availability.nextOpening.start)}
                                        </p>
                                    </>
                                ) : (
                                    <p className="text-sm">Aucune permanence n&apos;est programmée pour l&apos;instant.</p>
                                )}
                            </div>}
                            <p className="mt-6 text-sm leading-relaxed text-muted-foreground">
                                En cas de danger immédiat, appelez le 112. Pour parler à quelqu&apos;un tout de suite,
                                le 3114 (prévention du suicide) répond jour et nuit, gratuitement.
                            </p>
                            <button
                                onClick={() => setOpen(false)}
                                className="mt-auto rounded-xl px-6 py-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                                Fermer
                            </button>
                        </div>
                    ) : !consented ? (
                        /* Consent: three reassurances, then one clear choice */
                        <div className="flex flex-1 flex-col overflow-y-auto px-6 py-6">
                            <h3 className="text-xl font-semibold leading-snug">
                                Un bénévole formé peut vous écouter, sans jugement.
                            </h3>
                            <ul className="mt-6 space-y-4 text-sm leading-relaxed">
                                <li className="flex gap-3">
                                    <EyeOff className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true"/>
                                    <span>Vous restez anonyme : pas besoin de donner votre nom, et le bénévole ne voit pas qui vous êtes.</span>
                                </li>
                                <li className="flex gap-3">
                                    <Lock className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true"/>
                                    <span>Ce que vous dites reste confidentiel. Les bénévoles sont tenus au secret.</span>
                                </li>
                                <li className="flex gap-3">
                                    <Heart className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true"/>
                                    <span>Ce service est fait pour celles et ceux qui en ont besoin : merci de le respecter.</span>
                                </li>
                            </ul>
                            <p className="mt-6 text-xs text-muted-foreground">
                                En continuant, vous acceptez l&apos;ouverture d&apos;une écoute. {" "}
                                <a href="/confidentialite" target="_blank" rel="noreferrer"
                                   className="underline underline-offset-2 hover:text-foreground">
                                    Notre politique de confidentialité
                                    <span className="sr-only"> (s&apos;ouvre dans un nouvel onglet)</span>
                                </a>
                            </p>
                            <div className="mt-auto flex flex-col gap-2 pt-8">
                                <button
                                    onClick={() => {
                                        setConsented(true);
                                        try {
                                            localStorage.setItem('widget_consent', '1');
                                            localStorage.setItem('widget_visitor_name', 'Utilisateur');
                                        } catch {
                                        }
                                    }}
                                    className="rounded-xl bg-primary px-6 py-3 font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                                >
                                    Commencer la conversation
                                </button>
                                <button
                                    onClick={() => setOpen(false)}
                                    className="rounded-xl px-6 py-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                >
                                    Pas maintenant
                                </button>
                            </div>
                        </div>
                    ) : (
                        <>
                            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-5"
                                 role="log" aria-live="polite" aria-relevant="additions" aria-label="Conversation">
                                {loading && <p className="text-sm text-muted-foreground">Connexion…</p>}
                                {!loading && messages.length === 0 && !ended && (
                                    <div className="rounded-2xl bg-muted/60 px-4 py-3 text-sm leading-relaxed">
                                        Écrivez ce qui vous amène, avec vos mots. Un bénévole va vous répondre ici
                                        {ticketStatus === 'waiting' ? ' dès qu’il sera disponible.' : '.'}
                                    </div>
                                )}

                                {messages.map((m, idx) => {
                                    if (isSystem(m)) {
                                        const isLastSystem = !messages.slice(idx + 1).some(isSystem);
                                        return (
                                            <div key={m.id || idx} className="flex flex-col items-center gap-2 py-3">
                                                <span className="rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">
                                                    {m.content}
                                                </span>
                                                {isLastSystem && ended && (
                                                    <button onClick={openNewTicket}
                                                            className="text-xs font-medium text-primary underline-offset-2 hover:underline">
                                                        Ouvrir une nouvelle écoute
                                                    </button>
                                                )}
                                            </div>
                                        );
                                    }
                                    const mine = isMine(m);
                                    return (
                                        <div key={m.id || idx} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                                            <div className={cn(
                                                "max-w-[82%] px-4 py-2.5",
                                                mine
                                                    ? "rounded-2xl rounded-br-md bg-primary text-primary-foreground"
                                                    : "rounded-2xl rounded-bl-md border border-primary/30 bg-primary/15 text-foreground",
                                            )}>
                                                {mine
                                                    ? <p className="sr-only">Vous :</p>
                                                    : <p className="mb-0.5 text-xs font-semibold text-foreground/70">Bénévole Écoutant</p>}
                                                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{m.content}</p>
                                                <p className={cn("mt-1 text-right text-[11px]", mine ? "text-primary-foreground/75" : "text-muted-foreground")}>
                                                    {new Date(m.timestamp).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}
                                                </p>
                                            </div>
                                        </div>
                                    );
                                })}

                                {ended && ticketId && (
                                    <div className="border-t border-dashed pt-4">
                                        <FeedbackForm ticketID={ticketId}/>
                                    </div>
                                )}
                                <div ref={messagesEndRef}/>
                            </div>

                            {/* Voice: offered by the volunteer, never started by the page itself */}
                            {voice && ticketStatus === 'started' && (
                                <div className="px-4 pb-2">
                                    <VisitorCall getToken={getVoiceToken} compact/>
                                </div>
                            )}

                            <div className="border-t p-3">
                                {outage && !ended && (
                                    <p role="status" className="mb-2 flex items-start gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200">
                                        <WifiOff className="mt-0.5 size-4 shrink-0" aria-hidden="true"/>
                                        <span>La connexion avec le service est interrompue. Votre conversation est gardée : elle reprend dès que possible.</span>
                                    </p>
                                )}
                                {actionError && (
                                    <p role="alert" className="mb-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                                        {actionError}
                                    </p>
                                )}
                                {ended ? (
                                    <p className="py-2 text-center text-sm text-muted-foreground">
                                        Cette écoute est terminée.
                                    </p>
                                ) : (
                                    <form
                                        className="flex items-end gap-2"
                                        onSubmit={(e) => {
                                            e.preventDefault();
                                            handleSend();
                                        }}
                                    >
                                        <label htmlFor="widget-input" className="sr-only">Votre message</label>
                                        <textarea
                                            id="widget-input"
                                            rows={1}
                                            placeholder="Écrire un message…"
                                            value={input}
                                            onChange={(e) => setInput(e.target.value)}
                                            onKeyDown={(e) => {
                                                // Enter sends, Shift+Enter adds a line; not while a word is being composed
                                                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                                                    e.preventDefault();
                                                    handleSend();
                                                }
                                            }}
                                            maxLength={2000}
                                            className="max-h-32 min-h-11 flex-1 resize-none rounded-xl border bg-background px-4 py-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                        />
                                        <button
                                            type="submit"
                                            disabled={!input.trim()}
                                            className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition-opacity disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                                            aria-label="Envoyer"
                                        >
                                            <Send className="size-4" aria-hidden="true"/>
                                        </button>
                                    </form>
                                )}
                            </div>
                        </>
                    )}
                </div>
            )}
        </>
    );

    if (!portalEl || !isPublicPage(pathname)) return null;
    return createPortal(ui, portalEl);
}
