"use client";

import {useEffect, useRef} from "react";
import {usePathname} from "next/navigation";
import {toast} from "sonner";
import {apiFetch} from "@/lib/api";
import {useSocket} from "@/context/Socket";
import {playEvent} from "@/lib/sounds";
import {useVoice} from "@/context/Voice";

/** A call asking for support (GET /v1/voice/support, socket "voiceSupportRequest") */
interface SupportRequest {
    channelId: string;
    ticketId: number;
    volunteerName: string;
    at: string;
    requested?: boolean;
}

const toastId = (channelId: string) => `voice-support:${channelId}`;

/**
 * For the members who may listen in (managers on duty, holders of tickets.voice_support): a
 * volunteer in a voice écoute asks for support. A card stays until it is answered, the request is
 * withdrawn or the call ends; « Écouter l'appel » joins it from here, without a microphone (a
 * manager who is not the écoute's referent may not open its page, and need not: the call is enough).
 * On the écoute's own page its buttons say it. The API sends these only to those members.
 */
export function VoiceSupportAlerts() {
    const {socket} = useSocket();
    const {join} = useVoice();
    const joinRef = useRef(join);
    useEffect(() => {
        joinRef.current = join;
    }, [join]);
    const pathname = usePathname();
    const pathRef = useRef(pathname);

    useEffect(() => {
        const show = (r: SupportRequest, fresh: boolean) => {
            const path = `/app/ticket/${encodeURIComponent(r.channelId)}`;
            const label = `Écoute ${String(r.ticketId).padStart(5, "0")}`;
            // Already on that écoute: its buttons say it
            if (pathRef.current === path) return;
            if (fresh) playEvent("ticketOpened");
            toast(`${r.volunteerName} demande du soutien`, {
                id: toastId(r.channelId),
                description: `${label} en vocal : vous pouvez écouter l'appel, micro coupé. La personne n'en est pas informée.`,
                duration: Infinity,
                action: {
                    label: "Écouter l'appel",
                    onClick: () => void joinRef.current({type: "ticket", channelId: r.channelId, label, support: true}),
                },
            });
        };
        let gone = false;
        apiFetch("/v1/voice/support")
            .then((res: {requests?: SupportRequest[]}) => {
                if (!gone) for (const r of res.requests ?? []) show(r, false);
            })
            .catch(() => undefined);
        if (!socket) return () => {
            gone = true;
        };
        const onRequest = (r: SupportRequest) => {
            if (!r?.channelId) return;
            if (r.requested === false) toast.dismiss(toastId(r.channelId));
            else if (r.ticketId) show(r, true);
        };
        socket.on("voiceSupportRequest", onRequest);
        return () => {
            gone = true;
            socket.off("voiceSupportRequest", onRequest);
        };
    }, [socket]);

    // Opening the écoute takes its card away
    useEffect(() => {
        pathRef.current = pathname;
        const match = pathname?.match(/^\/app\/ticket\/([^/]+)$/);
        if (match) toast.dismiss(toastId(decodeURIComponent(match[1])));
    }, [pathname]);

    return null;
}
