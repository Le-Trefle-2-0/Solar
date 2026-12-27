"use client";

import {useCallback, useEffect, useRef, useState} from "react";
import {Loader2, Mic, MicOff, Phone, PhoneOff, Video, VideoOff} from "lucide-react";
import {type VoiceParticipant, VoiceSession, type VoiceStatus, VOICE_ERRORS} from "@/lib/voice/session";
import {VideoGrid} from "@/components/voice/video-grid";
import {slotLabel} from "@/lib/interviews";
import {cn} from "@/lib/utils";
import {browserServiceUrl} from "@/lib/service-url";

/** Same fallback as lib/api.ts (the person is not signed in). */
const apiUrl = () => (browserServiceUrl(process.env.NEXT_PUBLIC_API_URL) || window.location.origin.replace(":3000", ":3001")).replace(/\/$/, "");

type Token = {channelId: string; exp: number; t: string};
type TokenAnswer = {open?: boolean; startsAt?: string; durationMin?: number; token?: Token; error?: string};

async function fetchToken(application: string, s: string): Promise<TokenAnswer> {
    const r = await fetch(`${apiUrl()}/v1/recruitment/interview-token`, {
        method: "POST", headers: {"Content-Type": "application/json"}, cache: "no-store",
        body: JSON.stringify({application, s}),
    });
    return r.json();
}

/**
 * The person's side of their interview call: they join when it opens (15 minutes before), see
 * who from the team is there, and may turn their camera on.
 */
export function InterviewCall({application, signature}: {application: string; signature: string}) {
    const sessionRef = useRef<VoiceSession | null>(null);
    const [slot, setSlot] = useState<TokenAnswer | null>(null);
    const [status, setStatus] = useState<VoiceStatus>("idle");
    const [error, setError] = useState<string | null>(null);
    const [peers, setPeers] = useState<VoiceParticipant[]>([]);
    const [muted, setMuted] = useState(false);
    const [videos, setVideos] = useState<Record<string, MediaStream>>({});
    const [camera, setCamera] = useState(false);

    // Where the interview stands; checked again every minute until its call opens
    useEffect(() => {
        let stop = false;
        const check = () => fetchToken(application, signature).then(a => !stop && setSlot(a)).catch(() => !stop && setSlot({error: "connection"}));
        void check();
        const timer = setInterval(() => { if (!sessionRef.current) void check(); }, 60_000);
        return () => { stop = true; clearInterval(timer); };
    }, [application, signature]);

    const join = useCallback(async () => {
        setError(null);
        setStatus("connecting");
        const answer = await fetchToken(application, signature).catch(() => null);
        if (!answer?.open || !answer.token) {
            setStatus("error");
            setError("L'appel n'est pas ouvert pour l'instant.");
            if (answer) setSlot(answer);
            return;
        }
        const session = new VoiceSession({type: "interview", channelId: answer.token.channelId}, {voiceToken: answer.token}, {
            onStatus: (s, e) => {
                if (sessionRef.current !== session) return;
                setStatus(s);
                if (e) setError(e);
                if (s === "ended" || s === "error") sessionRef.current = null;
            },
            onParticipants: (list) => sessionRef.current === session && setPeers(list),
            onVideos: (all) => {
                if (sessionRef.current !== session) return;
                setVideos(all);
                setCamera(session.cameraOn);
            },
        });
        sessionRef.current = session;
        setMuted(false);
        await session.start();
    }, [application, signature]);

    const hangUp = useCallback(() => {
        sessionRef.current?.leave();
        sessionRef.current = null;
        setPeers([]);
        setVideos({});
        setCamera(false);
        setStatus("ended");
    }, []);

    const toggleCamera = useCallback(async () => {
        const s = sessionRef.current;
        if (!s) return;
        setError(null);
        try {
            await (s.cameraOn ? s.stopCamera() : s.startCamera());
        } catch {
            setError(VOICE_ERRORS.camera);
        }
        setCamera(s.cameraOn);
    }, []);

    const toggleMute = useCallback(() => {
        const s = sessionRef.current;
        if (!s) return;
        setMuted(!s.muted);
        void s.setMuted(!s.muted);
    }, []);

    useEffect(() => () => sessionRef.current?.leave(), []);

    if (!slot) {
        return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin"/> Vérification…</p>;
    }
    if (slot.error || !slot.startsAt) {
        return (
            <p className="rounded-2xl border bg-card p-5 text-sm">
                {slot.error === "connection" ? "Impossible de joindre Solar pour l'instant. Réessayez dans un moment." : "Vous n'avez pas d'entretien réservé."}
            </p>
        );
    }

    const when = slotLabel({startsAt: slot.startsAt, durationMin: slot.durationMin ?? 30});
    const inCall = status === "connected" || status === "reconnecting";
    const team = peers.filter(p => !p.self);

    return (
        <section aria-label="Appel d'entretien" className="rounded-2xl border border-violet-500/30 bg-card p-6">
            <p className="text-sm text-muted-foreground">{when} (heure de Paris)</p>
            <div className="mt-4 flex items-center gap-4" aria-live="polite">
                <span aria-hidden className={cn("flex size-14 shrink-0 items-center justify-center rounded-full bg-violet-600 text-white",
                    inCall && team.some(p => p.speaking) && "ring-4 ring-violet-500/30")}>
                    {status === "connecting" ? <Loader2 className="size-5 animate-spin"/> : <Phone className="size-5"/>}
                </span>
                <div className="min-w-0">
                    <p className="font-semibold">
                        {!slot.open && status === "idle" && "L'appel ouvre 15 minutes avant"}
                        {slot.open && status === "idle" && "L'appel est ouvert"}
                        {status === "connecting" && "Connexion…"}
                        {inCall && (team.length ? `En appel avec ${team.map(p => p.name).join(", ")}` : "Vous êtes dans l'appel, l'équipe arrive")}
                        {status === "ended" && "Vous avez quitté l'appel"}
                        {status === "error" && "L'appel n'a pas pu démarrer"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                        {status === "idle" && (slot.open ? "Votre micro sera demandé ; la caméra, seulement si vous l'activez." : "Cette page se met à jour toute seule.")}
                        {status === "connecting" && "Autorisez l'accès au micro si votre navigateur le demande."}
                        {inCall && (muted ? "Votre micro est coupé." : "Vous pouvez couper votre micro à tout moment.")}
                        {status === "ended" && "Vous pouvez revenir dans l'appel tant qu'il est ouvert."}
                        {status === "error" && error}
                    </p>
                </div>
            </div>
            {inCall && (
                <VideoGrid className="mt-5" tiles={peers.map(p => ({
                    id: p.peerId, name: p.self ? "Vous" : p.name, stream: videos[p.peerId] ?? null,
                    self: p.self, muted: p.muted, speaking: p.speaking,
                }))}/>
            )}
            {inCall && error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
            <div className="mt-5 flex flex-wrap gap-2">
                {(status === "idle" || status === "ended" || status === "error") && (
                    <button onClick={join} disabled={!slot.open}
                            className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-600 focus-visible:ring-offset-2">
                        <Phone className="size-4" aria-hidden/> {status === "idle" ? "Rejoindre l'entretien" : "Revenir dans l'appel"}
                    </button>
                )}
                {(inCall || status === "connecting") && (
                    <>
                        <button onClick={toggleMute} disabled={!inCall}
                                className="inline-flex items-center gap-2 rounded-xl border bg-background px-4 py-2.5 text-sm font-medium hover:bg-muted disabled:opacity-50">
                            {muted ? <MicOff className="size-4 text-red-600" aria-hidden/> : <Mic className="size-4" aria-hidden/>}
                            {muted ? "Réactiver le micro" : "Couper le micro"}
                        </button>
                        <button onClick={() => void toggleCamera()} disabled={!inCall} aria-pressed={camera}
                                className="inline-flex items-center gap-2 rounded-xl border bg-background px-4 py-2.5 text-sm font-medium hover:bg-muted disabled:opacity-50">
                            {camera ? <VideoOff className="size-4" aria-hidden/> : <Video className="size-4" aria-hidden/>}
                            {camera ? "Couper la caméra" : "Activer la caméra"}
                        </button>
                        <button onClick={hangUp} className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-medium text-white hover:opacity-90">
                            <PhoneOff className="size-4" aria-hidden/> Raccrocher
                        </button>
                    </>
                )}
            </div>
        </section>
    );
}
