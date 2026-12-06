"use client";

import {useCallback, useEffect, useRef, useState} from "react";
import {usePathname, useRouter} from "next/navigation";
import {AtSign, MessageCircle, X} from "lucide-react";
import {Avatar, AvatarFallback, AvatarImage} from "@/components/ui/avatar";
import {useSocket} from "@/context/Socket";
import {silencedForMe, watchOwnQuiet} from "@/lib/presence-store";
import {type AddressedEvent, addNotice, channelLabel, dropOpened, inAppNotice, type InAppNotice, type InAppNoticeKind} from "@/lib/in-app-notices";
import {cn} from "@/lib/utils";

/** How long a card stays (paused while the pointer is on it) */
const SHOWN_MS = 7000;
const LEAVE_MS = 180;

function initials(name: string): string {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join("") || "?";
}

/**
 * What is addressed to the member while they are elsewhere in Solar: a mention of them in a
 * channel, a direct message. Nothing for the rest of the channels' traffic (the sidebar marks it
 * unread), nothing for the conversation in front of them, nothing while Solar leaves them alone
 * (Ne pas déranger by hand, at night, on a day off, or outside their permanences). Top right,
 * one card per conversation, three at most; a click opens the conversation.
 *
 * The sounds and the desktop app's own notifications are DesktopNotifications.
 */
export function InAppNotifications({userId}: { userId: string }) {
    const {socket} = useSocket();
    const router = useRouter();
    const pathname = usePathname();
    const pathRef = useRef(pathname);
    const [notices, setNotices] = useState<InAppNotice[]>([]);
    const [leaving, setLeaving] = useState<Set<string>>(new Set());

    useEffect(() => {
        pathRef.current = pathname;
        // The conversation just opened: its card has said what it had to
        // eslint-disable-next-line react-hooks/set-state-in-effect -- follows the page in front
        setNotices(list => dropOpened(list, pathname));
    }, [pathname]);

    useEffect(() => watchOwnQuiet(userId), [userId]);

    useEffect(() => {
        if (!socket) return;
        const receive = (kind: InAppNoticeKind) => (event: AddressedEvent) => {
            const notice = inAppNotice(kind, event, {
                pathname: pathRef.current,
                visible: document.visibilityState === "visible",
                // Ne pas déranger (by hand, the night, a day off) or outside my permanences
                doNotDisturb: silencedForMe("addressed"),
                now: Date.now(),
            });
            if (!notice) return;
            setLeaving(set => {
                if (!set.has(notice.id)) return set;
                const next = new Set(set);
                next.delete(notice.id);
                return next;
            });
            setNotices(list => addNotice(list, notice));
        };
        const onMention = receive("mention");
        const onDirect = receive("direct");
        socket.on("mention", onMention);
        socket.on("directMessage", onDirect);
        return () => {
            socket.off("mention", onMention);
            socket.off("directMessage", onDirect);
        };
    }, [socket, userId]);

    const dismiss = useCallback((id: string) => {
        setLeaving(set => new Set(set).add(id));
        window.setTimeout(() => {
            setNotices(list => list.filter(n => n.id !== id));
            setLeaving(set => {
                const next = new Set(set);
                next.delete(id);
                return next;
            });
        }, LEAVE_MS);
    }, []);

    if (!notices.length) return null;

    return (
        <section aria-label="Notifications" aria-live="polite"
                 className="pointer-events-none fixed top-14 right-3 z-[60] md:top-3 flex w-[22rem] max-w-[calc(100vw-1.5rem)] flex-col gap-2">
            {notices.map(notice => (
                <NoticeCard key={notice.id} notice={notice} leaving={leaving.has(notice.id)}
                            onOpen={() => {
                                dismiss(notice.id);
                                router.push(notice.path);
                            }}
                            onDismiss={() => dismiss(notice.id)}/>
            ))}
        </section>
    );
}

function NoticeCard({notice, leaving, onOpen, onDismiss}: {
    notice: InAppNotice;
    leaving: boolean;
    onOpen: () => void;
    onDismiss: () => void;
}) {
    const mention = notice.kind === "mention";
    const Badge = mention ? AtSign : MessageCircle;
    const others = notice.count - 1;
    return (
        <article
            className={cn(
                "group pointer-events-auto relative overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg ring-1 ring-black/5",
                leaving
                    ? "motion-safe:animate-out motion-safe:fade-out motion-safe:slide-out-to-right-4 motion-safe:duration-200 opacity-0"
                    : "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-right-4 motion-safe:duration-200",
            )}>
            <button type="button" onClick={onOpen}
                    className="flex w-full gap-3 p-3 pr-9 text-left transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none">
                <span className="relative block size-9 shrink-0 self-start">
                    <Avatar className="size-9">
                        {notice.authorImage && <AvatarImage src={notice.authorImage} alt=""/>}
                        <AvatarFallback className="bg-primary/15 text-xs font-medium text-primary">{initials(notice.authorName)}</AvatarFallback>
                    </Avatar>
                    <span className="absolute -right-1 -bottom-1 flex size-[18px] items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-popover">
                        <Badge className="size-2.5" strokeWidth={3} aria-hidden/>
                    </span>
                </span>
                <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-1.5">
                        <span className="truncate text-sm font-semibold">{notice.authorName}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                            {mention ? "vous a mentionné·e" : "vous a écrit"}
                        </span>
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{channelLabel(notice.kind, notice.channelId)}</span>
                    {notice.preview && (
                        <span className="mt-1 line-clamp-2 text-sm leading-snug text-foreground/90 break-words">{notice.preview}</span>
                    )}
                    {others > 0 && (
                        <span className="mt-1 block text-xs font-medium text-primary">
                            + {others} autre{others > 1 ? "s" : ""} message{others > 1 ? "s" : ""}
                        </span>
                    )}
                </span>
            </button>
            <button type="button" onClick={onDismiss} aria-label="Fermer la notification"
                    className="absolute top-2 right-2 rounded-md p-1 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100">
                <X className="size-3.5" aria-hidden/>
            </button>
            {/* The time left: paused while the pointer is on the card; a new message starts it again */}
            {!leaving && (
                <span key={notice.at} aria-hidden onAnimationEnd={onDismiss}
                      style={{animationDuration: `${SHOWN_MS}ms`}}
                      className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-primary/50 [animation-name:notice-timer] [animation-timing-function:linear] [animation-fill-mode:forwards] group-hover:[animation-play-state:paused] group-focus-within:[animation-play-state:paused]"/>
            )}
        </article>
    );
}
