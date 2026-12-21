"use client";

import {useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode} from "react";
import {ArrowUp, Check, Clock, Headphones, CornerUpLeft, EyeOff, Loader2, LockKeyhole, LogOut, MoreVertical, Pencil, ShieldCheck, SmilePlus, Trash2, X} from "lucide-react";
import {cn} from "@/lib/utils";
import {EmojiPicker, EmojiPickerContent, EmojiPickerFooter, EmojiPickerSearch} from "@/components/ui/emoji-picker";
import {formatOpening, formatTime, REACTIONS, type ActivityMessage, type Availability, type TicketStatus} from "./client";

/**
 * What the Discord Activity shows, without any network: the real page (activity-app.tsx) and the
 * preview (?preview=…) both render these. Dark like Discord, in Le Trèfle's teal.
 */

const TEAL = "#9bd2d2";

/**
 * Discord draws its own bar over the top of the Activity on a phone (the name of the conversation,
 * « Leave ») and the home indicator at the bottom: it gives their room in these CSS variables, the
 * device's own insets otherwise. Everything stays inside them.
 */
const SAFE = {
    top: "max(var(--discord-safe-area-inset-top, 0px), env(safe-area-inset-top))",
    bottom: "max(var(--discord-safe-area-inset-bottom, 0px), env(safe-area-inset-bottom))",
    left: "max(var(--discord-safe-area-inset-left, 0px), env(safe-area-inset-left))",
    right: "max(var(--discord-safe-area-inset-right, 0px), env(safe-area-inset-right))",
};

export function Shell({children}: {children: ReactNode}) {
    return (
        // Fixed to the frame: the page itself never scrolls (no white band under it on a phone), only the conversation
        <div className="fixed inset-0 flex flex-col overflow-clip overscroll-none bg-[#16181b] text-[#e6e8ea] [font-family:var(--font-geist-sans)]"
             style={{paddingTop: SAFE.top, paddingBottom: SAFE.bottom, paddingLeft: SAFE.left, paddingRight: SAFE.right}}>
            {/* A soft light behind everything: the room is calm, not clinical. overflow-clip, not hidden:
                a hidden overflow can still be scrolled (focus, menus), shifting the whole page */}
            <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 h-[28rem] w-[46rem] -translate-x-1/2 rounded-full opacity-[0.18] blur-3xl"
                 style={{background: `radial-gradient(closest-side, ${TEAL}, transparent)`}}/>
            <div className="relative flex min-h-0 flex-1 flex-col">{children}</div>
        </div>
    );
}

/**
 * The Activity in Discord's small window (desktop, after moving to another conversation; a phone's
 * picture-in-picture): too small for the conversation, so only where it stands, in a glance.
 * Nothing can be typed there: a click brings the Activity back to full size (Discord does that).
 */
export function CompactView({reference, title, line, tone = "calm", pulse = false}: {
    reference?: string;
    title: string;
    /** The last message, or what is going on. */
    line?: string | null;
    tone?: "calm" | "warning" | "error";
    pulse?: boolean;
}) {
    return (
        <div className="fixed inset-0 flex flex-col justify-center gap-1.5 overflow-hidden bg-[#16181b] px-4 py-3 text-[#e6e8ea] [font-family:var(--font-geist-sans)]">
            <div aria-hidden className="pointer-events-none absolute -top-24 left-1/2 h-60 w-96 -translate-x-1/2 rounded-full opacity-[0.16] blur-3xl"
                 style={{background: `radial-gradient(closest-side, ${TEAL}, transparent)`}}/>
            <div className="relative flex items-center gap-2">
                <Clover className="h-7 w-7 shrink-0"/>
                <p className="min-w-0 flex-1 truncate text-[0.95rem] font-semibold text-white">{title}</p>
                {reference && <span className="shrink-0 text-[0.7rem] text-[#8b9096]">n° {reference}</span>}
            </div>
            {line && (
                <p className={cn(
                    "relative line-clamp-3 text-[0.9rem] leading-snug",
                    tone === "error" ? "text-[#f19d9d]" : tone === "warning" ? "text-[#e9d3b5]" : "text-[#c9cdd1]",
                )}>
                    {pulse && <span aria-hidden className="mr-1.5 inline-block h-2 w-2 animate-pulse rounded-full bg-[#9bd2d2] align-middle motion-reduce:animate-none"/>}
                    {line}
                </p>
            )}
        </div>
    );
}

function Clover({className}: {className?: string}) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src="/logo.svg" alt="" className={cn("select-none", className)} draggable={false}/>;
}

/** Centered column for every screen that is not the conversation. */
function Stage({children}: {children: ReactNode}) {
    return (
        <div className="flex min-h-0 flex-1 overflow-y-auto">
            <div className="m-auto flex w-full max-w-md flex-col items-center px-6 py-10 text-center">{children}</div>
        </div>
    );
}

function Title({children}: {children: ReactNode}) {
    return (
        <h1 className="mt-6 text-[2rem] leading-[1.05] font-semibold tracking-tight text-white uppercase [font-family:var(--font-barlow-condensed)] sm:text-[2.4rem]">
            {children}
        </h1>
    );
}

function Urgent() {
    return (
        <p className="mt-8 text-xs leading-relaxed text-[#8b9096]">
            En cas de danger immédiat, appelle le <span className="font-semibold text-[#c9cdd1]">112</span>.
            Le <span className="font-semibold text-[#c9cdd1]">3114</span> (prévention du suicide) répond jour et nuit, gratuitement.
        </p>
    );
}

function PrimaryButton({children, onClick, busy, disabled}: {children: ReactNode; onClick?: () => void; busy?: boolean; disabled?: boolean}) {
    return (
        <button type="button" onClick={onClick} disabled={busy || disabled}
                className="mt-8 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#9bd2d2] px-6 text-[0.95rem] font-semibold text-[#0e2626] shadow-[0_8px_30px_-8px_rgba(155,210,210,0.55)] transition hover:bg-[#b2e0e0] focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none active:translate-y-px disabled:opacity-60">
            {busy && <Loader2 className="h-4 w-4 animate-spin"/>}
            {children}
        </button>
    );
}

export function LoadingView({label = "Connexion sécurisée…"}: {label?: string}) {
    return (
        <Stage>
            <Clover className="h-16 w-16 animate-pulse opacity-90"/>
            <p className="mt-6 text-sm text-[#9aa0a6]">{label}</p>
        </Stage>
    );
}

const PROMISES = [
    {icon: EyeOff, title: "Anonyme", text: "Le bénévole ne voit ni ton pseudo ni ton profil Discord."},
    {icon: LockKeyhole, title: "Pas de messages dans Discord", text: "Tes messages ne sont pas enregistrés dans Discord : seul Le Trèfle les garde, selon sa politique de confidentialité."},
    {icon: LogOut, title: "Tu arrêtes quand tu veux", text: "Un bouton suffit pour terminer l'écoute."},
];

export function WelcomeView({onStart, busy, waitingAhead}: {
    onStart: () => void;
    busy?: boolean;
    waitingAhead?: number;
}) {
    return (
        <Stage>
            <Clover className="h-16 w-16 drop-shadow-[0_6px_24px_rgba(155,210,210,0.35)]"/>
            <Title>Un espace pour parler,<br/>en toute confidentialité</Title>
            <p className="mt-4 text-[0.95rem] leading-relaxed text-[#b5babf]">
                Des bénévoles écoutants formés t&apos;accueillent, sans jugement, le temps qu&apos;il te faut.
            </p>
            <ul className="mt-8 w-full space-y-3 text-left">
                {PROMISES.map(({icon: Icon, title, text}) => (
                    <li key={title} className="flex gap-3 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3.5">
                        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#9bd2d2]/12 text-[#9bd2d2]">
                            <Icon className="h-4 w-4"/>
                        </span>
                        <span>
                            <span className="block text-sm font-medium text-white">{title}</span>
                            <span className="block text-[0.8rem] leading-snug text-[#9aa0a6]">{text}</span>
                        </span>
                    </li>
                ))}
            </ul>
            <PrimaryButton onClick={onStart} busy={busy}>Commencer l&apos;écoute</PrimaryButton>
            {!!waitingAhead && (
                <p className="mt-3 text-xs text-[#d7a86e]">Beaucoup de personnes attendent : un peu de patience.</p>
            )}
            <Urgent/>
        </Stage>
    );
}

export function ClosedView({availability}: {availability: Availability}) {
    const next = availability.nextOpening;
    return (
        <Stage>
            <Clover className="h-14 w-14 opacity-70 grayscale-[30%]"/>
            <Title>{availability.paused ? "Les bénévoles sont tous occupés" : "La permanence est fermée"}</Title>
            {availability.notice ? (
                <p className="mt-4 text-[0.95rem] leading-relaxed whitespace-pre-line text-[#b5babf]">{availability.notice}</p>
            ) : (
                <p className="mt-4 text-[0.95rem] leading-relaxed text-[#b5babf]">
                    {availability.paused
                        ? "La permanence ne prend pas de nouvelle écoute pour le moment. Réessaie un peu plus tard."
                        : "Nos bénévoles ne sont pas disponibles en ce moment."}
                </p>
            )}
            {!availability.paused && (
                <div className="mt-8 flex w-full items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.03] p-4 text-left">
                    <Clock className="h-5 w-5 shrink-0 text-[#9bd2d2]"/>
                    <span className="text-sm">
                        <span className="block text-[#9aa0a6]">Prochaine permanence</span>
                        <span className="block font-medium text-white first-letter:uppercase">
                            {next ? formatOpening(next.start) : "pas encore programmée"}
                        </span>
                    </span>
                </div>
            )}
            <Urgent/>
        </Stage>
    );
}

export function EndedView({onRestart, canRestart}: {onRestart: () => void; canRestart: boolean}) {
    return (
        <Stage>
            <Clover className="h-14 w-14"/>
            <Title>L&apos;écoute est terminée</Title>
            <p className="mt-4 text-[0.95rem] leading-relaxed text-[#b5babf]">
                Merci de nous avoir fait confiance. Prends soin de toi : tu peux revenir quand tu en as besoin.
            </p>
            {canRestart && <PrimaryButton onClick={onRestart}>Ouvrir une nouvelle écoute</PrimaryButton>}
            <Urgent/>
        </Stage>
    );
}

export function ErrorView({title, text, onRetry, detail}: {title: string; text: string; onRetry?: () => void; detail?: string}) {
    return (
        <Stage>
            <Clover className="h-14 w-14 opacity-60 grayscale"/>
            <Title>{title}</Title>
            <p className="mt-4 text-[0.95rem] leading-relaxed text-[#b5babf]">{text}</p>
            {onRetry && <PrimaryButton onClick={onRetry}>Réessayer</PrimaryButton>}
            {/* What failed, for whoever helps: never a message, only the step and its error */}
            {detail && <p className="mt-4 break-all font-mono text-[0.7rem] text-[#6f757b]">{detail}</p>}
            <Urgent/>
        </Stage>
    );
}

/** Before anything reaches Solar: Discord tells who the person is, once they allow it. */
export function ConnectView({onConnect, busy, refused, detail}: {onConnect: () => void; busy: boolean; refused: boolean; detail?: string}) {
    return (
        <Stage>
            <Clover className="h-16 w-16"/>
            <Title>{refused ? "Connexion non autorisée" : "Connecte-toi avec Discord"}</Title>
            <p className="mt-4 text-[0.95rem] leading-relaxed text-[#b5babf]">
                Le Trèfle a seulement besoin de ton identifiant Discord, pour te répondre et retrouver ton écoute.
                Ni tes messages Discord, ni tes serveurs, ni ton adresse e-mail.
            </p>
            <PrimaryButton onClick={onConnect} busy={busy}>Se connecter avec Discord</PrimaryButton>
            {refused && detail && <p className="mt-4 break-all font-mono text-[0.7rem] text-[#6f757b]">{detail}</p>}
            <Urgent/>
        </Stage>
    );
}

// ---- The conversation ----

const STATUS: Record<string, {label: string; dot: string; text: string}> = {
    waiting: {label: "En attente d'un bénévole", dot: "bg-[#e0a458]", text: "text-[#e9c08f]"},
    started: {label: "Un bénévole t'écoute", dot: "bg-[#5fd39a]", text: "text-[#9fe5c2]"},
};

function StatusPill({status}: {status: TicketStatus}) {
    const s = STATUS[status] ?? {label: "Écoute terminée", dot: "bg-[#8b9096]", text: "text-[#b5babf]"};
    return (
        <span className={cn("inline-flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-white/[0.04] px-2.5 py-1 text-xs", s.text)}>
            <span className="relative flex h-2 w-2">
                {status === "waiting" && <span className={cn("absolute inline-flex h-full w-full animate-ping rounded-full opacity-60", s.dot)}/>}
                <span className={cn("relative inline-flex h-2 w-2 rounded-full", s.dot)}/>
            </span>
            {s.label}
        </span>
    );
}

function Menu({onClose}: {onClose: () => void}) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const away = (e: PointerEvent) => {
            if (!ref.current?.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("pointerdown", away);
        return () => document.removeEventListener("pointerdown", away);
    }, [open]);
    const item = "flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm transition hover:bg-white/[0.06] focus-visible:bg-white/[0.06] focus-visible:outline-none";
    return (
        <div ref={ref} className="relative">
            <button type="button" aria-label="Options de l'écoute" aria-expanded={open} onClick={() => setOpen(o => !o)}
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9aa0a6] transition hover:bg-white/[0.06] hover:text-white focus-visible:ring-2 focus-visible:ring-white/40 focus-visible:outline-none">
                <MoreVertical className="h-5 w-5"/>
            </button>
            {open && (
                <div role="menu" className="absolute top-11 right-0 z-20 w-64 rounded-xl border border-white/[0.08] bg-[#22252a] p-1.5 shadow-2xl">
                    <button role="menuitem" type="button" className={cn(item, "text-[#f19d9d]")} onClick={() => { setOpen(false); onClose(); }}>
                        <LogOut className="h-4 w-4"/> Terminer l&apos;écoute
                    </button>
                </div>
            )}
        </div>
    );
}

/**
 * The volunteer proposed a call. Discord gives its Activities no microphone: the call opens on
 * Solar's page, outside Discord, and the écoute stays here.
 */
function CallBanner({onJoin}: {onJoin: () => Promise<void>}) {
    const [busy, setBusy] = useState(false);
    return (
        <div className="border-b border-[#9bd2d2]/15 bg-[#9bd2d2]/[0.07] px-4 py-3">
            <div className="mx-auto flex max-w-2xl items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#9bd2d2]/15 text-[#9bd2d2]">
                    <Headphones className="h-4.5 w-4.5"/>
                </span>
                <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-white">Le bénévole te propose un appel</p>
                    <p className="text-xs leading-snug text-[#9aa0a6]">Il s&apos;ouvre dans ton navigateur : Discord ne permet pas le micro ici.</p>
                </div>
                <button type="button" disabled={busy}
                        onClick={async () => {
                            setBusy(true);
                            await onJoin();
                            setBusy(false);
                        }}
                        className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#9bd2d2] px-3.5 text-sm font-semibold text-[#0e2626] transition hover:bg-[#b2e0e0] disabled:opacity-60">
                    {busy ? <Loader2 className="h-4 w-4 animate-spin"/> : <Headphones className="h-4 w-4"/>} Rejoindre
                </button>
            </div>
        </div>
    );
}

/** « Le bénévole écrit… », where its next message will appear. */
function TypingBubble() {
    return (
        <div className="mt-3 flex items-center gap-2" role="status" aria-live="polite">
            <span className="flex items-center gap-1 rounded-2xl rounded-bl-md border border-white/[0.06] bg-[#25282d] px-3.5 py-3">
                {[0, 1, 2].map(i => (
                    <span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#9aa0a6] motion-reduce:animate-none"
                          style={{animationDelay: `${i * 150}ms`}}/>
                ))}
            </span>
            <span className="text-xs text-[#8b9096]">Le bénévole écrit…</span>
        </div>
    );
}

/** How far a bubble is dragged sideways before letting go answers it (as in Solar's mobile app). */
const SWIPE_TO_REPLY = 56;

function Bubble({message, first, selected, onSelect, onReply, onReact, onMoreReactions, onEdit, onDelete}: {
    message: ActivityMessage;
    first: boolean;
    selected: boolean;
    onSelect: () => void;
    onReply: () => void;
    onReact: (emoji: string, added: boolean) => void;
    onMoreReactions: () => void;
    /** The person's own messages only. */
    onEdit?: () => void;
    onDelete?: () => void;
}) {
    const reactions = message.reactions ?? [];
    // « Supprimer » asks once more, in place: Discord's frame may not show the browser's own dialogs
    const [confirmDelete, setConfirmDelete] = useState(false);
    const actionsRef = useRef<HTMLDivElement>(null);
    // Swipe to answer: the bubble follows the finger sideways, the conversation still scrolls up and down
    const [offset, setOffset] = useState(0);
    const drag = useRef<{x: number; y: number; id: number; horizontal: boolean | null; moved: boolean} | null>(null);

    // The actions of the last message open under it, behind the composer: brought into view
    useEffect(() => {
        if (selected) actionsRef.current?.scrollIntoView({block: "nearest", behavior: "smooth"});
    }, [selected]);

    const onPointerDown = (e: ReactPointerEvent) => {
        if (e.pointerType === "mouse") return;
        drag.current = {x: e.clientX, y: e.clientY, id: e.pointerId, horizontal: null, moved: false};
    };
    const onPointerMove = (e: ReactPointerEvent) => {
        const d = drag.current;
        if (!d || d.id !== e.pointerId) return;
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (d.horizontal === null && Math.hypot(dx, dy) > 8) d.horizontal = Math.abs(dx) > Math.abs(dy);
        if (!d.horizontal) return;
        d.moved = true;
        // Either way, with resistance past the threshold
        const sign = Math.sign(dx), size = Math.abs(dx);
        setOffset(sign * (size < SWIPE_TO_REPLY ? size : SWIPE_TO_REPLY + (size - SWIPE_TO_REPLY) * 0.25));
    };
    const onPointerEnd = () => {
        const d = drag.current;
        drag.current = null;
        if (d?.moved && Math.abs(offset) >= SWIPE_TO_REPLY) onReply();
        setOffset(0);
    };

    return (
        <div className={cn("flex flex-col", message.mine ? "items-end" : "items-start", first ? "mt-4" : "mt-1")}>
            {first && !message.mine && (
                <span className="mb-1 ml-1 text-[0.7rem] font-medium tracking-wide text-[#9bd2d2] uppercase">Bénévole écoutant</span>
            )}
            {/* A tap shows what can be done with the message: answer it, react to it */}
            <div className="relative flex max-w-[85%] items-center sm:max-w-[70%]">
            {offset !== 0 && (
                <CornerUpLeft aria-hidden className={cn(
                    "absolute h-4 w-4 text-[#9bd2d2] transition-opacity",
                    offset > 0 ? "left-0" : "right-0",
                    Math.abs(offset) >= SWIPE_TO_REPLY ? "opacity-100" : "opacity-40",
                )}/>
            )}
            <button type="button" aria-expanded={selected}
                    aria-label={selected ? "Masquer les actions" : "Répondre ou réagir à ce message"}
                    onClick={() => {
                        // The end of a swipe is not a tap
                        if (offset !== 0) return;
                        setConfirmDelete(false);
                        onSelect();
                    }}
                    onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}
                    style={{transform: offset ? `translateX(${offset}px)` : undefined, transition: offset ? "none" : "transform 150ms ease-out"}}
                    className={cn("touch-pan-y select-none",
                        "max-w-full rounded-2xl px-3.5 py-2 text-left text-[0.93rem] leading-relaxed break-words whitespace-pre-wrap",
                        "focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none",
                        message.mine
                            ? "rounded-br-md bg-[#9bd2d2] text-[#0e2626]"
                            : "rounded-bl-md border border-white/[0.06] bg-[#25282d] text-[#e6e8ea]",
                        selected && "ring-2 ring-white/40",
                    )}>
                {message.replyTo && (
                    <span className={cn(
                        "mb-1.5 block border-l-2 pl-2 text-[0.8rem] leading-snug line-clamp-2",
                        message.mine ? "border-[#2f5a5a]/60 text-[#2f5a5a]" : "border-[#9bd2d2]/60 text-[#9aa0a6]",
                    )}>
                        <span className="font-medium">{message.replyTo.mine ? "Toi" : "Bénévole"}</span> · {message.replyTo.content}
                    </span>
                )}
                {message.content}
                <span className={cn("ml-2 inline-block translate-y-px text-[0.65rem]", message.mine ? "text-[#2f5a5a]" : "text-[#7d8288]")}>
                    {message.edited && <span className="mr-1 italic">modifié ·</span>}
                    {formatTime(message.timestamp)}
                </span>
            </button>
            </div>
            {reactions.length > 0 && (
                <div className={cn("relative z-10 -mt-1.5 flex flex-wrap gap-1", message.mine ? "mr-2 justify-end" : "ml-2")}>
                    {reactions.map(r => (
                        <button key={r.emoji} type="button" onClick={() => onReact(r.emoji, !r.mine)}
                                aria-label={`${r.emoji} ${r.count}${r.mine ? ", ta réaction : la retirer" : ""}`} aria-pressed={r.mine}
                                className={cn(
                                    "flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs leading-none shadow-sm",
                                    r.mine ? "border-[#9bd2d2]/50 bg-[#1f3434] text-[#cfeeee]" : "border-white/[0.08] bg-[#202327] text-[#b5babf]",
                                )}>
                            <span>{r.emoji}</span>{r.count > 1 && <span>{r.count}</span>}
                        </button>
                    ))}
                </div>
            )}
            {selected && (
                <div ref={actionsRef} className={cn("mt-1.5 flex scroll-mb-3 items-center gap-0.5 rounded-full border border-white/[0.08] bg-[#202327] p-1 shadow-lg", message.mine ? "mr-1" : "ml-1")}>
                    {REACTIONS.map(emoji => {
                        const mine = reactions.some(r => r.emoji === emoji && r.mine);
                        return (
                            <button key={emoji} type="button" onClick={() => onReact(emoji, !mine)} aria-pressed={mine}
                                    aria-label={mine ? `Retirer ${emoji}` : `Réagir ${emoji}`}
                                    className={cn("flex h-9 w-9 items-center justify-center rounded-full text-lg transition hover:bg-white/[0.08]", mine && "bg-[#1f3434]")}>
                                {emoji}
                            </button>
                        );
                    })}
                    <button type="button" onClick={onMoreReactions} aria-label="Choisir un autre emoji"
                            className="flex h-9 w-9 items-center justify-center rounded-full text-[#b5babf] transition hover:bg-white/[0.08] hover:text-white">
                        <SmilePlus className="h-5 w-5"/>
                    </button>
                    <span aria-hidden className="mx-0.5 h-5 w-px bg-white/[0.1]"/>
                    <button type="button" onClick={onReply}
                            className="flex h-9 items-center gap-1.5 rounded-full px-3 text-sm text-[#e6e8ea] transition hover:bg-white/[0.08]">
                        <CornerUpLeft className="h-4 w-4"/> Répondre
                    </button>
                </div>
            )}
            {selected && (onEdit || onDelete) && (
                <div className={cn("mt-1 flex items-center gap-1", message.mine ? "mr-1" : "ml-1")}>
                    {onEdit && !confirmDelete && (
                        <button type="button" onClick={onEdit}
                                className="flex h-9 items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#202327] px-3 text-sm text-[#e6e8ea] shadow-lg transition hover:bg-[#2a2d32]">
                            <Pencil className="h-4 w-4"/> Modifier
                        </button>
                    )}
                    {onDelete && (confirmDelete ? (
                        <>
                            <button type="button" onClick={() => setConfirmDelete(false)}
                                    className="flex h-9 items-center rounded-full border border-white/[0.08] bg-[#202327] px-3 text-sm text-[#b5babf] shadow-lg transition hover:bg-[#2a2d32]">
                                Annuler
                            </button>
                            <button type="button" onClick={onDelete}
                                    className="flex h-9 items-center gap-1.5 rounded-full bg-[#c25555] px-3 text-sm font-medium text-white shadow-lg transition hover:bg-[#d06464]">
                                <Check className="h-4 w-4"/> Supprimer pour de bon
                            </button>
                        </>
                    ) : (
                        <button type="button" onClick={() => setConfirmDelete(true)}
                                className="flex h-9 items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#202327] px-3 text-sm text-[#f19d9d] shadow-lg transition hover:bg-[#2a2d32]">
                            <Trash2 className="h-4 w-4"/> Supprimer
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

export function ChatView({reference, status, messages, onSend, onReact, onEdit, onDelete, onClose, notice, typing = false, onTyping, call = false, onJoinCall}: {
    /** The volunteer proposed a call. */
    call?: boolean;
    onJoinCall?: () => Promise<void>;
    reference: string;
    status: TicketStatus;
    messages: ActivityMessage[];
    /** The person rewrites or takes back one of their messages. */
    onEdit: (messageId: number, content: string) => Promise<boolean>;
    onDelete: (messageId: number) => void;
    /** The volunteer is writing. */
    typing?: boolean;
    /** The person is writing (for the volunteer's « en train d'écrire »). */
    onTyping?: () => void;
    onSend: (text: string, replyTo: number | null) => Promise<boolean>;
    onReact: (messageId: number, emoji: string, added: boolean) => void;
    onClose: () => void;
    /** A short line above the composer (an error, a lost connection). */
    notice?: string | null;
}) {
    const [text, setText] = useState("");
    const [sending, setSending] = useState(false);
    // The message whose actions are shown, and the one being answered
    const [selected, setSelected] = useState<number | null>(null);
    const [replyTo, setReplyTo] = useState<ActivityMessage | null>(null);
    // The person's message being rewritten in the composer
    const [editing, setEditing] = useState<ActivityMessage | null>(null);
    // The message a free emoji is being chosen for
    const [picking, setPicking] = useState<number | null>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);

    // Follow the conversation as it grows
    useLayoutEffect(() => {
        const list = listRef.current;
        if (list) list.scrollTop = list.scrollHeight;
    }, [messages.length, typing]);

    // The composer grows with the text, up to a few lines
    useLayoutEffect(() => {
        const input = inputRef.current;
        if (!input) return;
        input.style.height = "auto";
        input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
    }, [text]);

    const send = async () => {
        const content = text.trim();
        if (!content || sending) return;
        setSending(true);
        if (editing) {
            if (content === editing.content || await onEdit(editing.id, content)) {
                setText("");
                setEditing(null);
            }
        } else if (await onSend(content, replyTo?.id ?? null)) {
            setText("");
            setReplyTo(null);
        }
        setSending(false);
        inputRef.current?.focus();
    };

    return (
        <>
            <header className="flex items-center gap-3 border-b border-white/[0.06] bg-[#16181b]/80 px-4 py-3 backdrop-blur">
                <Clover className="h-8 w-8"/>
                <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.95rem] leading-tight font-semibold text-white">Le Trèfle 2.0</p>
                    <p className="truncate text-xs text-[#8b9096]">Écoute n° {reference} · anonyme</p>
                </div>
                <StatusPill status={status}/>
                <Menu onClose={onClose}/>
            </header>

            {call && onJoinCall && <CallBanner onJoin={onJoinCall}/>}

            <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 pb-4" aria-live="polite">
                <div className="mx-auto flex max-w-2xl flex-col">
                    <div className="mx-auto mt-5 flex max-w-sm items-center gap-2 rounded-full border border-white/[0.06] bg-white/[0.03] px-3 py-1.5 text-[0.72rem] text-[#8b9096]">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#9bd2d2]"/>
                        Cette conversation n&apos;est pas enregistrée dans Discord
                    </div>
                    {status === "waiting" && (
                        <div className="mt-5 rounded-2xl border border-[#e0a458]/20 bg-[#e0a458]/[0.06] p-4 text-sm leading-relaxed text-[#e9d3b5]">
                            Ta demande est bien arrivée. Un bénévole écoutant va te répondre, en général sous 20 minutes.
                            Tu peux déjà écrire ce que tu ressens : il le lira en arrivant.
                        </div>
                    )}
                    {messages.map((m, i) => (
                        <Bubble key={m.id} message={m} first={i === 0 || messages[i - 1].mine !== m.mine}
                                selected={selected === m.id}
                                onSelect={() => setSelected(id => (id === m.id ? null : m.id))}
                                onReply={() => {
                                    setReplyTo(m);
                                    setSelected(null);
                                    inputRef.current?.focus();
                                }}
                                onReact={(emoji, added) => {
                                    onReact(m.id, emoji, added);
                                    setSelected(null);
                                }}
                                onMoreReactions={() => {
                                    setPicking(m.id);
                                    setSelected(null);
                                }}
                                onEdit={m.mine ? () => {
                                    setEditing(m);
                                    setReplyTo(null);
                                    setText(m.content);
                                    setSelected(null);
                                    inputRef.current?.focus();
                                } : undefined}
                                onDelete={m.mine ? () => {
                                    onDelete(m.id);
                                    setSelected(null);
                                    if (editing?.id === m.id) {
                                        setEditing(null);
                                        setText("");
                                    }
                                } : undefined}/>
                    ))}
                    {typing && <TypingBubble/>}
                </div>
            </div>

            <footer className="border-t border-white/[0.06] bg-[#16181b] px-3 py-3">
                {notice && <p className="mx-auto mb-2 max-w-2xl px-1 text-xs text-[#e9a0a0]">{notice}</p>}
                {editing && (
                    <div className="mx-auto mb-2 flex max-w-2xl items-center gap-2 rounded-lg border-l-2 border-[#e0a458] bg-white/[0.04] py-1.5 pr-1 pl-2.5 text-xs">
                        <Pencil className="h-3.5 w-3.5 shrink-0 text-[#e0a458]"/>
                        <p className="min-w-0 flex-1 truncate text-[#b5babf]">
                            <span className="font-medium text-[#e6e8ea]">Modification</span> · {editing.content}
                        </p>
                        <button type="button" aria-label="Annuler la modification"
                                onClick={() => {
                                    setEditing(null);
                                    setText("");
                                }}
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#9aa0a6] hover:bg-white/[0.08] hover:text-white">
                            <X className="h-4 w-4"/>
                        </button>
                    </div>
                )}
                {replyTo && (
                    <div className="mx-auto mb-2 flex max-w-2xl items-center gap-2 rounded-lg border-l-2 border-[#9bd2d2] bg-white/[0.04] py-1.5 pr-1 pl-2.5 text-xs">
                        <CornerUpLeft className="h-3.5 w-3.5 shrink-0 text-[#9bd2d2]"/>
                        <p className="min-w-0 flex-1 truncate text-[#b5babf]">
                            <span className="font-medium text-[#e6e8ea]">{replyTo.mine ? "Ton message" : "Bénévole"}</span> · {replyTo.content}
                        </p>
                        <button type="button" onClick={() => setReplyTo(null)} aria-label="Ne plus répondre à ce message"
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#9aa0a6] hover:bg-white/[0.08] hover:text-white">
                            <X className="h-4 w-4"/>
                        </button>
                    </div>
                )}
                <form className="mx-auto flex max-w-2xl items-end gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
                    <label htmlFor="activity-message" className="sr-only">Ton message</label>
                    <textarea
                        id="activity-message"
                        ref={inputRef}
                        rows={1}
                        value={text}
                        maxLength={2000}
                        onChange={(e) => {
                            setText(e.target.value);
                            if (e.target.value.trim()) onTyping?.();
                        }}
                        onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                void send();
                            }
                        }}
                        placeholder="Écris ton message…"
                        className="min-h-12 flex-1 resize-none rounded-xl border border-white/[0.08] bg-[#202327] px-4 py-3 text-[0.95rem] leading-snug text-white placeholder:text-[#6f747a] focus:border-[#9bd2d2]/60 focus:outline-none"
                    />
                    <button type="submit" aria-label={editing ? "Enregistrer la modification" : "Envoyer"} disabled={!text.trim() || sending}
                            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#9bd2d2] text-[#0e2626] transition hover:bg-[#b2e0e0] focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none disabled:bg-white/[0.06] disabled:text-[#5c6167]">
                        {sending ? <Loader2 className="h-5 w-5 animate-spin"/> : editing ? <Check className="h-5 w-5"/> : <ArrowUp className="h-5 w-5"/>}
                    </button>
                </form>
            </footer>
            {picking !== null && (
                <EmojiSheet
                    onPick={(emoji) => {
                        const mine = messages.find(m => m.id === picking)?.reactions?.some(r => r.emoji === emoji && r.mine);
                        if (!mine) onReact(picking, emoji, true);
                        setPicking(null);
                    }}
                    onClose={() => setPicking(null)}
                />
            )}
        </>
    );
}

/** Any emoji, from a sheet over the conversation: Solar's picker, in French, its list served by the site. */
function EmojiSheet({onPick, onClose}: {onPick: (emoji: string) => void; onClose: () => void}) {
    return (
        <div className="absolute inset-0 z-30 flex items-end justify-center bg-black/50 backdrop-blur-[2px] sm:items-center" role="dialog" aria-modal="true" aria-label="Choisir un emoji"
             onClick={(e) => {
                 if (e.target === e.currentTarget) onClose();
             }}>
            <div className="dark w-full max-w-sm overflow-hidden rounded-t-2xl border border-white/[0.08] bg-[#202327] shadow-2xl sm:rounded-2xl">
                <div className="flex items-center justify-between px-4 pt-3 pb-1">
                    <p className="text-sm font-medium text-white">Réagir avec…</p>
                    <button type="button" onClick={onClose} aria-label="Fermer"
                            className="flex h-8 w-8 items-center justify-center rounded-md text-[#9aa0a6] hover:bg-white/[0.08] hover:text-white">
                        <X className="h-4 w-4"/>
                    </button>
                </div>
                <EmojiPicker className="h-[340px] w-full bg-transparent" locale="fr" emojibaseUrl="/emojibase" columns={8}
                             onEmojiSelect={({emoji}) => onPick(emoji)}>
                    <EmojiPickerSearch placeholder="Rechercher un emoji"/>
                    <EmojiPickerContent/>
                    <EmojiPickerFooter/>
                </EmojiPicker>
            </div>
        </div>
    );
}

/** Asked before ending the écoute: a dialog of the Activity itself (no browser confirm in Discord's frame). */
export function ConfirmClose({onConfirm, onCancel}: {onConfirm: () => void; onCancel: () => void}) {
    return (
        <div className="absolute inset-0 z-30 flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center" role="dialog" aria-modal="true" aria-labelledby="confirm-close-title">
            <div className="w-full max-w-sm rounded-2xl border border-white/[0.08] bg-[#202327] p-5 shadow-2xl">
                <h2 id="confirm-close-title" className="text-lg font-semibold text-white">Terminer l&apos;écoute ?</h2>
                <p className="mt-2 text-sm leading-relaxed text-[#9aa0a6]">
                    Le bénévole sera prévenu. Tu pourras en ouvrir une nouvelle pendant la permanence.
                </p>
                <div className="mt-5 flex gap-2">
                    <button type="button" onClick={onCancel} autoFocus
                            className="h-11 flex-1 rounded-xl border border-white/[0.08] text-sm font-medium text-white transition hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-white/40 focus-visible:outline-none">
                        Continuer
                    </button>
                    <button type="button" onClick={onConfirm}
                            className="h-11 flex-1 rounded-xl bg-[#c25555] text-sm font-semibold text-white transition hover:bg-[#d06464] focus-visible:ring-2 focus-visible:ring-white/40 focus-visible:outline-none">
                        Terminer
                    </button>
                </div>
            </div>
        </div>
    );
}

