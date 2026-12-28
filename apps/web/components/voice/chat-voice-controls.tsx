"use client";

import {useEffect, useState} from "react";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {Copy, Ear, EarOff, Headphones, LifeBuoy, Loader2, Phone, PhoneCall, PhoneOff, PhoneMissed} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {apiFetch} from "@/lib/api";
import {useVoice} from "@/context/Voice";
import {useSocket} from "@/context/Socket";
import {usePermissions} from "@/hooks/use-permissions";
import {useVoiceStatus} from "@/hooks/use-voice-status";
import {cn} from "@/lib/utils";
import {errorText} from "@/lib/error-text";

/**
 * An open voice channel, like a Discord one, for every volunteer: a permanence's, or the
 * volunteers' chat's (`label` then names it in the voice panel).
 */
export function PermanenceVoiceControls({channelId, label = "Vocal de la permanence", size}: {channelId: string; label?: string; size?: "sm"}) {
    const {room, status, join, leave} = useVoice();
    const {rooms, available} = useVoiceStatus();
    const state = rooms[channelId];
    const inThisRoom = room?.type === "permanence" && room.channelId === channelId;
    const people = state?.type === "permanence" ? state.participants : [];

    return (
        <div className="flex items-center gap-2">
            {people.length > 0 && (
                <span className={cn("hidden items-center rounded-md border bg-background text-muted-foreground md:inline-flex",
                    size === "sm" ? "h-8 px-2 text-xs" : "h-9 px-3 text-sm")}
                      title={people.map(p => p.name).join(", ")}>
                    {people.length === 1 ? "1 personne" : `${people.length} personnes`} en vocal
                </span>
            )}
            {inThisRoom ? (
                <Button variant="outline" size={size} onClick={leave}>
                    <PhoneOff/> Quitter le vocal
                </Button>
            ) : (
                <Button
                    variant="outline"
                    size={size}
                    disabled={!available || status === "connecting"}
                    title={available ? `Rejoindre le salon vocal (${label})` : "Service vocal indisponible"}
                    onClick={() => join({type: "permanence", channelId, label})}
                >
                    {status === "connecting" ? <Loader2 className="animate-spin"/> : <Headphones/>} Rejoindre le vocal
                </Button>
            )}
        </div>
    );
}

interface TicketVoiceProps {
    channelId: string;
    /** 2 = in progress. */
    status: number;
    voice: boolean;
    assignedUserId: string | null | undefined;
    currentUserId: string | undefined;
    /** e.g. "Écoute 00042" */
    label: string;
    /** An active manager of the permanence (#334): may step into the call */
    manager?: boolean;
    /** The volunteer in the call asks for support (when, ISO), else null */
    supportAt?: string | null;
}

/**
 * Voice écoute: the volunteer switches the écoute to voice (the person is then offered to join,
 * on the website or through the Discord bot), joins the one-to-one call, and can end it.
 * The active managers see whether a call is going on.
 */
export function TicketVoiceControls({channelId, status, voice, assignedUserId, currentUserId, label, manager = false, supportAt = null}: TicketVoiceProps) {
    const [confirm, confirmDialog] = useConfirm();
    const {room, status: voiceStatus, participants, join, leave} = useVoice();
    const {rooms, available} = useVoiceStatus();
    const {socket} = useSocket();
    const {can, permissions} = usePermissions();
    const [isVoice, setIsVoice] = useState(voice);
    const [link, setLink] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [supportRequested, setSupportRequested] = useState(!!supportAt);

    useEffect(() => setIsVoice(voice), [voice]);
    useEffect(() => setSupportRequested(!!supportAt), [supportAt]);
    useEffect(() => {
        if (!socket) return;
        const onVoice = (d: {channelId?: string; voice?: boolean}) => {
            if (d?.channelId !== channelId) return;
            setIsVoice(d.voice !== false);
            if (d.voice === false) {
                setLink(null);
                setSupportRequested(false);
            }
        };
        // The team only: never sent to the person's widget
        const onSupport = (d: {channelId?: string; requested?: boolean}) => {
            if (d?.channelId === channelId) setSupportRequested(d.requested === true);
        };
        socket.on("ticketVoice", onVoice);
        socket.on("ticketVoiceSupport", onSupport);
        return () => {
            socket.off("ticketVoice", onVoice);
            socket.off("ticketVoiceSupport", onSupport);
        };
    }, [socket, channelId]);

    const handles = currentUserId !== undefined && (assignedUserId === currentUserId || (manager && can("tickets.send_message_all")));
    const canCall = can("tickets.launch_voice") && handles;
    const call = rooms[channelId];
    const ticketCall = call?.type === "ticket" ? call : null;
    const inThisCall = room?.type === "ticket" && room.channelId === channelId && !room.support;
    const listeningIn = room?.type === "ticket" && room.channelId === channelId && !!room.support;
    const otherVolunteerIn = !!ticketCall?.volunteer && !inThisCall && !listeningIn;
    // Support: asked by the volunteer in the call; a manager on duty or a holder of the permission listens in
    // (the permission itself: admin.sudo alone does not, as for the calls' state, #333)
    const mayListenIn = !handles && (manager || permissions.includes("tickets.voice_support"));
    const listeners = inThisCall ? participants.filter(p => p.support && !p.self) : [];

    if (status !== 2 && !ticketCall?.volunteer && !ticketCall?.visitor) return null;

    const switchToVoice = async () => {
        setBusy(true);
        try {
            const res = await apiFetch("/v1/voice/tickets", {method: "POST", body: JSON.stringify({channelId})});
            setIsVoice(true);
            setLink(res.link ?? null);
            // Where the person comes from is not the volunteer's business: the same words either way
            toast.success("Écoute passée en vocal : la personne est invitée à rejoindre l'appel.");
        } catch (e: any) {
            toast.error(errorText(e, "Impossible de passer en vocal"));
        } finally {
            setBusy(false);
        }
    };

    const endVoice = async () => {
        if (!await confirm({
            title: "Arrêter le vocal ?",
            description: "L'appel se termine pour vous et pour la personne ; l'écoute continue par écrit.",
            action: "Arrêter le vocal",
            destructive: true,
        })) return;
        setBusy(true);
        try {
            await apiFetch("/v1/voice/tickets/end", {method: "POST", body: JSON.stringify({channelId})});
            if (inThisCall) leave();
            setIsVoice(false);
            setLink(null);
            toast.success("Vocal arrêté : l'écoute continue par écrit.");
        } catch (e: any) {
            toast.error(errorText(e, "Impossible d'arrêter le vocal"));
        } finally {
            setBusy(false);
        }
    };

    const askSupport = async (requested: boolean) => {
        setBusy(true);
        try {
            const res = await apiFetch("/v1/voice/tickets/support", {method: "POST", body: JSON.stringify({channelId, requested})});
            setSupportRequested(requested);
            if (!requested) toast.success("Demande de soutien retirée.");
            else if (res.alerted > 0) {
                toast.success("Soutien demandé", {
                    description: "Les référent·es de service et la direction du pôle sont prévenu·es. La personne n'en est pas informée.",
                });
            } else {
                toast("Soutien demandé, mais personne n'est disponible pour l'instant", {
                    description: "Personne de l'encadrement n'est prévenu pour l'instant. La demande reste visible jusqu'à ce que vous la retiriez.",
                });
            }
        } catch (e: any) {
            toast.error(errorText(e, "Impossible de demander du soutien"));
        } finally {
            setBusy(false);
        }
    };

    const copyLink = async () => {
        if (!link) return;
        try {
            await navigator.clipboard.writeText(link);
            toast.success("Lien d'appel copié (valable 1 heure)");
        } catch {
            toast.error("Impossible de copier le lien");
        }
    };

    // Call state, in words, at the same height as the buttons
    const both = !!ticketCall?.volunteer && !!ticketCall?.visitor;
    const state = both ? {text: "Appel en cours", dot: "bg-emerald-500", tone: "border-emerald-600/40 text-emerald-800 dark:text-emerald-300"}
        : ticketCall?.volunteer ? {text: "En attente de la personne", dot: "bg-amber-500", tone: "border-amber-500/40 text-amber-800 dark:text-amber-300"}
            : ticketCall?.visitor ? {text: "La personne attend le bénévole", dot: "bg-amber-500 animate-pulse", tone: "border-amber-500/40 text-amber-800 dark:text-amber-300"}
                : {text: "Écoute vocale : personne en ligne", dot: "bg-muted-foreground/40", tone: "text-muted-foreground"};

    return (
        <div className="flex items-center gap-2">
            {confirmDialog}
            {isVoice && (
                <span role="status"
                      className={cn("inline-flex h-9 items-center gap-2 rounded-md border bg-background px-3 text-sm font-medium", state.tone)}>
                    <span className={cn("size-2 rounded-full", state.dot)} aria-hidden="true"/>
                    {state.text}
                </span>
            )}

            {canCall && status === 2 && !isVoice && (
                <Button variant="outline" onClick={switchToVoice} disabled={busy || !available}
                        title={available ? "Proposer un échange vocal à la personne" : "Service vocal indisponible"}>
                    {busy ? <Loader2 className="animate-spin"/> : <PhoneCall/>} Passer en vocal
                </Button>
            )}

            {canCall && isVoice && status === 2 && (inThisCall ? (
                <Button variant="outline" onClick={leave}>
                    <PhoneOff/> Quitter l&apos;appel
                </Button>
            ) : (
                <Button
                    variant="outline"
                    onClick={() => join({type: "ticket", channelId, label})}
                    disabled={!available || otherVolunteerIn || voiceStatus === "connecting"}
                    title={otherVolunteerIn ? "Un autre bénévole est déjà dans l'appel" : "Rejoindre l'appel"}
                >
                    {voiceStatus === "connecting" ? <Loader2 className="animate-spin"/> : <Phone/>} Rejoindre l&apos;appel
                </Button>
            ))}

            {/* Support: the volunteer in the call asks for it, or withdraws it (whoever listens in leaves) */}
            {canCall && isVoice && status === 2 && inThisCall && (supportRequested ? (
                <Button variant="outline" onClick={() => askSupport(false)} disabled={busy}
                        className="border-sky-500/50 text-sky-800 dark:text-sky-300"
                        title={listeners.length
                            ? `${listeners.map(p => p.name).join(", ")} écoute en soutien. Retirer la demande le fait quitter l'appel.`
                            : "Soutien demandé : un·e référent·e peut rejoindre l'appel, micro coupé. Cliquez pour retirer la demande."}>
                    <LifeBuoy/>
                    {listeners.length ? `${listeners.map(p => p.name).join(", ")} en soutien · Retirer` : "Soutien demandé · Retirer"}
                </Button>
            ) : (
                <Button variant="outline" onClick={() => askSupport(true)} disabled={busy}
                        title="Un·e référent·e de service ou la direction du pôle peut rejoindre l'appel pour écouter, micro coupé. La personne n'en est pas informée.">
                    <LifeBuoy/> Demander du soutien
                </Button>
            ))}

            {/* Listening in, at the volunteer's request: no microphone */}
            {mayListenIn && isVoice && status === 2 && (listeningIn ? (
                <Button variant="outline" onClick={leave}>
                    <EarOff/> Arrêter d&apos;écouter
                </Button>
            ) : supportRequested && (
                <Button variant="outline" onClick={() => join({type: "ticket", channelId, label, support: true})}
                        disabled={!available || !ticketCall?.volunteer || voiceStatus === "connecting"}
                        className="border-sky-500/50 text-sky-800 dark:text-sky-300"
                        title={ticketCall?.volunteer
                            ? "Le bénévole demande du soutien : écouter l'appel, micro coupé. Il voit que vous écoutez ; la personne n'en est pas informée."
                            : "Le bénévole n'est pas dans l'appel en ce moment"}>
                    {voiceStatus === "connecting" ? <Loader2 className="animate-spin"/> : <Ear/>} Écouter en soutien
                </Button>
            ))}

            {canCall && isVoice && (
                <Button variant="outline" onClick={endVoice} disabled={busy}
                        className="text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
                        title="Terminer l'appel pour vous et pour la personne ; l'écoute continue par écrit">
                    <PhoneMissed/> Arrêter le vocal
                </Button>
            )}

            {link && (
                <Button variant="ghost" size="icon" onClick={copyLink} title="Copier le lien d'appel envoyé à la personne"
                        aria-label="Copier le lien d'appel envoyé à la personne">
                    <Copy aria-hidden="true"/>
                </Button>
            )}
        </div>
    );
}
