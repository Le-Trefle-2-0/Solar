"use client";

import {useCallback, useEffect, useState} from "react";
import {BellOff, CalendarClock, Clock, Trash2} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {apiFetch} from "@/lib/api";
import {useSocket} from "@/context/Socket";
import {useIsMobile} from "@/hooks/use-mobile";
import {cn} from "@/lib/utils";
import {mentionsToText} from "@/lib/mentions";
import {channelMentionsToText} from "@/lib/channel-mentions";
import {whenLabel} from "@/lib/when-label";

/**
 * Scheduled send (digital well-being): write now, deliver later, so a message written at 23 h
 * reaches its readers at 9 h. The API sends it (apps/api/src/routes/v1/scheduledMessages.ts); until
 * then only its author sees it, under the box, and may cancel it.
 */

export type ScheduledMessage = {id: string; channelId: string; content: string; sendAt: string};

/** The next 9 h (today if before, else tomorrow): the usual "when they are up" */
export function nextMorning(now = new Date()): Date {
    const d = new Date(now);
    d.setHours(9, 0, 0, 0);
    if (d.getTime() - now.getTime() < 60_000) d.setDate(d.getDate() + 1);
    return d;
}

function presets(now = new Date()): {label: string; at: Date}[] {
    const morning = nextMorning(now);
    const afternoon = new Date(morning);
    afternoon.setHours(14);
    const monday = new Date(now);
    monday.setDate(now.getDate() + ((8 - now.getDay()) % 7 || 7));
    monday.setHours(9, 0, 0, 0);
    const list = [{label: whenLabel(morning, now), at: morning}, {label: whenLabel(afternoon, now), at: afternoon}];
    if (monday.getTime() !== morning.getTime()) list.push({label: whenLabel(monday, now), at: monday});
    return list;
}

/** "2026-12-24T09:00" for a datetime-local field, in the computer's time zone */
const localInput = (d: Date) => {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** My scheduled messages in this channel, kept current (sent ones leave the list). */
export function useScheduledMessages(channelId: string, enabled: boolean) {
    const {socket} = useSocket();
    const [list, setList] = useState<ScheduledMessage[]>([]);
    const load = useCallback(() => {
        if (!enabled) return Promise.resolve();
        return apiFetch(`/v1/scheduled-messages?channelId=${encodeURIComponent(channelId)}`)
            .then((res: {scheduled?: ScheduledMessage[]}) => setList(res.scheduled ?? []), () => undefined);
    }, [channelId, enabled]);

    useEffect(() => {
        const first = setTimeout(() => void load(), 0);
        return () => clearTimeout(first);
    }, [load]);

    // While some wait: a sent one arrives as a message in the channel, and leaves the list
    useEffect(() => {
        if (!list.length) return;
        const next = Math.min(...list.map(m => new Date(m.sendAt).getTime())) - Date.now();
        const timer = setTimeout(() => void load(), Math.max(5_000, Math.min(next + 25_000, 5 * 60_000)));
        const onMessage = () => void load();
        socket?.on("message", onMessage);
        return () => {
            clearTimeout(timer);
            socket?.off("message", onMessage);
        };
    }, [list, load, socket]);

    const cancel = async (id: string) => {
        try {
            await apiFetch(`/v1/scheduled-messages/${encodeURIComponent(id)}`, {method: "DELETE"});
            setList(l => l.filter(m => m.id !== id));
            toast.success("Envoi programmé annulé");
        } catch {
            toast.error("Ce message n'a pas pu être annulé : il est peut-être déjà parti.");
            void load();
        }
    };

    return {list, reload: load, cancel};
}

/** The clock beside « Envoyer »: pick when the message in the box goes. */
export function ScheduleButton({disabled, onSchedule}: {disabled: boolean; onSchedule: (at: Date) => Promise<boolean>}) {
    const isMobile = useIsMobile();
    const [open, setOpen] = useState(false);
    const [custom, setCustom] = useState("");
    const [busy, setBusy] = useState(false);
    const [now, setNow] = useState(() => new Date());

    const pick = async (at: Date) => {
        setBusy(true);
        const ok = await onSchedule(at);
        setBusy(false);
        if (ok) setOpen(false);
    };

    const onOpenChange = (next: boolean) => {
        setOpen(next);
        if (next) {
            const at = new Date();
            setNow(at);
            setCustom(localInput(nextMorning(at)));
        }
    };

    const trigger = (
        <Button type="button" variant="ghost" size="icon" aria-label="Programmer l'envoi" title="Programmer l'envoi" disabled={disabled}>
            <CalendarClock aria-hidden/>
        </Button>
    );
    const title = "Programmer l'envoi";
    const help = "Le message partira tout seul. D'ici là, vous seul·e le voyez.";
    const choices = (
        <>
            <div className="flex flex-col gap-2 md:gap-1">
                {presets(now).map(p => (
                    <Button key={p.at.toISOString()} variant="outline" size={isMobile ? "default" : "sm"} disabled={busy}
                            className="justify-start" onClick={() => void pick(p.at)}>
                        <Clock className="size-4" aria-hidden/> <span className="first-letter:uppercase">{p.label}</span>
                    </Button>
                ))}
            </div>
            <div className="space-y-1.5">
                <Label htmlFor="schedule-at" className="text-xs">Autre moment</Label>
                <div className="flex gap-2">
                    <Input id="schedule-at" type="datetime-local" value={custom} onChange={e => setCustom(e.target.value)}
                           min={localInput(new Date(now.getTime() + 60_000))} className="min-w-0 md:h-8"/>
                    <Button size={isMobile ? "default" : "sm"} disabled={busy || !custom} onClick={() => {
                        const at = new Date(custom);
                        if (Number.isNaN(at.getTime())) return;
                        void pick(at);
                    }}>OK</Button>
                </div>
            </div>
        </>
    );

    // On a phone, a window at the top of the screen: beside the button, at the bottom, it covered the
    // message and left the date picker no room to open
    if (isMobile) return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogTrigger asChild>{trigger}</DialogTrigger>
            <DialogContent className="top-4 max-h-[calc(100dvh-2rem)] translate-y-0 overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription>{help}</DialogDescription>
                </DialogHeader>
                {choices}
            </DialogContent>
        </Dialog>
    );

    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            <PopoverTrigger asChild>{trigger}</PopoverTrigger>
            <PopoverContent align="end" className="w-72 space-y-3">
                <div>
                    <p className="text-sm font-semibold">{title}</p>
                    <p className="text-xs text-muted-foreground">{help}</p>
                </div>
                {choices}
            </PopoverContent>
        </Popover>
    );
}

/** Under the box: my messages waiting to go here, each with its time and « Annuler ». Mentions read
 * as "@Name", as in the box. */
export function ScheduledList({list, cancel, names}: {list: ScheduledMessage[]; cancel: (id: string) => void; names: Map<string, string>}) {
    const [open, setOpen] = useState(false);
    if (!list.length) return null;
    const first = new Date(list[0].sendAt);
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button type="button"
                        className="flex items-center gap-1.5 self-start rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <CalendarClock className="size-3.5" aria-hidden/>
                    {list.length === 1
                        ? `1 message programmé, ${whenLabel(first)}`
                        : `${list.length} messages programmés, le premier ${whenLabel(first)}`}
                </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-96 max-w-[calc(100vw-2rem)] p-2">
                <p className="px-2 pb-1 pt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Vos messages programmés</p>
                <ul className="max-h-80 space-y-1 overflow-y-auto">
                    {list.map(m => (
                        <li key={m.id} className="flex items-start gap-2 rounded-md p-2 hover:bg-muted/50">
                            <div className="min-w-0 flex-1">
                                <p className="text-xs font-medium first-letter:uppercase">{whenLabel(new Date(m.sendAt))}</p>
                                <p className="line-clamp-2 break-words text-sm text-muted-foreground">{channelMentionsToText(mentionsToText(m.content, names))}</p>
                            </div>
                            <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label="Annuler cet envoi" title="Annuler cet envoi"
                                    onClick={() => cancel(m.id)}>
                                <Trash2 className="size-4" aria-hidden/>
                            </Button>
                        </li>
                    ))}
                </ul>
            </PopoverContent>
        </Popover>
    );
}

export type QuietMention = {id: string; name: string; why: "dnd" | "offline"};

/**
 * Before mentioning someone who is not connected or asked not to be disturbed: send anyway,
 * schedule for the morning, or keep writing.
 */
export function MentionWarningDialog({targets, canSchedule, onSend, onSchedule, onCancel}: {
    targets: QuietMention[] | null;
    canSchedule: boolean;
    onSend: () => void;
    onSchedule: (at: Date) => void;
    onCancel: () => void;
}) {
    const morning = nextMorning();
    const dnd = targets?.filter(t => t.why === "dnd") ?? [];
    const offline = targets?.filter(t => t.why === "offline") ?? [];
    const names = (list: QuietMention[]) => list.map(t => t.name).join(", ");
    return (
        <AlertDialog open={!!targets} onOpenChange={open => !open && onCancel()}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle className="flex items-center gap-2"><BellOff className="size-5 text-muted-foreground" aria-hidden/>Mentionner quand même ?</AlertDialogTitle>
                    <AlertDialogDescription asChild>
                        <div className="space-y-2">
                            {dnd.length > 0 && (
                                <p><strong className="text-foreground">{names(dnd)}</strong> {dnd.length > 1 ? "ont" : "a"} demandé à ne pas être dérangé·e{dnd.length > 1 ? "·s" : ""} en ce moment.</p>
                            )}
                            {offline.length > 0 && (
                                <p><strong className="text-foreground">{names(offline)}</strong> {offline.length > 1 ? "ne sont" : "n'est"} pas connecté·e{offline.length > 1 ? "·s" : ""} à Solar.</p>
                            )}
                            <p>Si ça peut attendre, programmez l&apos;envoi : le message partira {whenLabel(morning)}.</p>
                        </div>
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className={cn("gap-2")}>
                    <AlertDialogCancel>Continuer d&apos;écrire</AlertDialogCancel>
                    {canSchedule && (
                        <Button variant="outline" onClick={() => onSchedule(morning)}>
                            <CalendarClock className="size-4" aria-hidden/> Programmer
                        </Button>
                    )}
                    <Button onClick={onSend}>Envoyer quand même</Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
