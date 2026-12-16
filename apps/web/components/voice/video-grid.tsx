"use client";

import {useEffect, useRef} from "react";
import {MicOff, User} from "lucide-react";
import {cn} from "@/lib/utils";

export type VideoTile = {
    id: string;
    name: string;
    stream: MediaStream | null;
    self?: boolean;
    muted?: boolean;
    speaking?: boolean;
};

function Picture({stream, mirrored}: {stream: MediaStream; mirrored: boolean}) {
    const ref = useRef<HTMLVideoElement>(null);
    useEffect(() => {
        const video = ref.current;
        if (!video) return;
        video.srcObject = stream;
        video.play().catch(() => undefined);
        return () => {
            video.srcObject = null;
        };
    }, [stream]);
    // Sound comes through the call's own audio: the picture is always silent
    return <video ref={ref} autoPlay playsInline muted className={cn("h-full w-full object-cover", mirrored && "-scale-x-100")}/>;
}

/**
 * The people of a call, as pictures: their camera when on, their initial otherwise. One's own
 * picture is mirrored, as in a mirror.
 */
export function VideoGrid({tiles, className}: {tiles: VideoTile[]; className?: string}) {
    if (!tiles.length) return null;
    return (
        <ul aria-label="Participants de l'appel"
            className={cn("grid gap-2", tiles.length === 1 ? "grid-cols-1" : tiles.length <= 4 ? "grid-cols-2" : "grid-cols-3", className)}>
            {tiles.map(t => (
                <li key={t.id} className={cn("relative aspect-video overflow-hidden rounded-xl bg-neutral-900 ring-2 ring-transparent transition-shadow",
                    t.speaking && !t.muted && "ring-violet-500")}>
                    {t.stream ? <Picture stream={t.stream} mirrored={!!t.self}/> : (
                        <div className="flex h-full w-full items-center justify-center">
                            <span className="flex size-14 items-center justify-center rounded-full bg-neutral-700 text-xl font-semibold text-white" aria-hidden>
                                {t.name.trim()[0]?.toUpperCase() ?? <User className="size-6"/>}
                            </span>
                        </div>
                    )}
                    <span className="absolute bottom-1.5 left-1.5 flex max-w-[calc(100%-0.75rem)] items-center gap-1 truncate rounded-md bg-black/60 px-2 py-0.5 text-xs text-white">
                        {t.muted && <MicOff className="size-3 shrink-0 text-red-400" aria-label="micro coupé"/>}
                        <span className="truncate">{t.name}</span>
                    </span>
                </li>
            ))}
        </ul>
    );
}
