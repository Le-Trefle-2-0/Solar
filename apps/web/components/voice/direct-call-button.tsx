"use client";

import {Loader2, Phone, PhoneOff} from "lucide-react";
import {Button} from "@/components/ui/button";
import {useDirectCall} from "@/context/DirectCall";
import {useVoice} from "@/context/Voice";
import {useVoiceStatus} from "@/hooks/use-voice-status";
import {cn} from "@/lib/utils";

/**
 * In a private conversation's header: call the other member, see the call ringing or going on,
 * hang up; or join back a call still going on (after a reload, from another device).
 */
export function DirectCallButton({channelId, name}: {channelId: string; name: string}) {
    const {callOf, call, rejoin: rejoinCall, hangUp} = useDirectCall();
    const {room, status} = useVoice();
    const {rooms, available} = useVoiceStatus();
    const current = callOf(channelId);
    const inThisCall = room?.type === "direct" && room.channelId === channelId;
    const state = rooms[channelId];
    const othersInRoom = state?.type === "direct" && state.participants.length > 0;

    if (inThisCall) {
        const connecting = status === "connecting" || status === "reconnecting";
        const ringing = current?.ringing ?? false;
        return (
            <div className="ml-auto flex items-center gap-2">
                <span role="status"
                      className={cn("hidden h-9 items-center gap-2 rounded-md border bg-background px-3 text-sm font-medium sm:inline-flex",
                          ringing || connecting ? "border-amber-500/40 text-amber-800 dark:text-amber-300" : "border-emerald-600/40 text-emerald-800 dark:text-emerald-300")}>
                    <span aria-hidden className={cn("size-2 rounded-full", ringing || connecting ? "bg-amber-500 motion-safe:animate-pulse" : "bg-emerald-500")}/>
                    {connecting ? "Connexion…" : ringing ? "Ça sonne…" : "Appel en cours"}
                </span>
                <Button variant="outline" onClick={hangUp}
                        className="text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300">
                    <PhoneOff/> Raccrocher
                </Button>
            </div>
        );
    }

    // Someone (the other member, or me on another device) is in this conversation's call
    const rejoin = othersInRoom;
    return (
        <Button variant="outline" className="ml-auto"
                disabled={!available || status === "connecting"}
                title={!available ? "Service vocal indisponible" : rejoin ? "Rejoindre l'appel en cours" : `Appeler ${name}`}
                aria-label={rejoin ? "Rejoindre l'appel en cours" : `Appeler ${name}`}
                onClick={() => void (rejoin ? rejoinCall(channelId, name) : call(channelId, name))}>
            {status === "connecting" ? <Loader2 className="animate-spin"/> : <Phone/>}
            <span className="hidden sm:inline">{rejoin ? "Rejoindre l'appel" : "Appeler"}</span>
        </Button>
    );
}
