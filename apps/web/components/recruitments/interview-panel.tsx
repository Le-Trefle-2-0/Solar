"use client";

import {useEffect, useState} from "react";
import Link from "next/link";
import {CalendarClock, ExternalLink, Headphones, Mic, MicOff, PhoneOff, Video, VideoOff} from "lucide-react";
import {Button} from "@/components/ui/button";
import {useVoice} from "@/context/Voice";
import {isCallOpen, slotLabel} from "@/lib/interviews";
import {VideoGrid} from "@/components/voice/video-grid";

/**
 * The interview on an application's file: when, with whom, and its call in Solar (open from
 * 15 minutes before), with the cameras of those who turn theirs on. The call stays in the app's
 * voice dock while navigating, like any other (the pictures show here only).
 */
export function InterviewPanel({interview, applicant, atInterviewStep}: {
    interview: {id: string; startsAt: Date; durationMin: number; teamsJoinUrl: string | null; participants: {id: string; name: string}[]} | null;
    applicant: string;
    atInterviewStep: boolean;
}) {
    const {room, join, leave, participants, videos, camera, toggleCamera, muted, toggleMute} = useVoice();
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 30_000);
        return () => clearInterval(timer);
    }, []);

    if (!interview) {
        if (!atInterviewStep) return null;
        return (
            <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-violet-500/30 bg-violet-500/5 p-4 text-sm">
                <CalendarClock className="h-4 w-4 shrink-0 text-violet-600" aria-hidden/>
                <span className="min-w-0 flex-1">Pas encore d&apos;entretien réservé : la personne choisit un moment où assez de personnes de l&apos;équipe sont disponibles, depuis son lien.</span>
                <Button asChild variant="outline" size="sm"><Link href="/app/recruitments/entretiens">Disponibilités</Link></Button>
            </section>
        );
    }

    if (interview.teamsJoinUrl) {
        return (
            <section aria-labelledby="application-interview" className="rounded-2xl border border-violet-500/30 bg-violet-500/5 p-4 sm:p-5">
                <h2 id="application-interview" className="text-sm font-semibold">Entretien sur Microsoft Teams</h2>
                <p className="mt-1 text-sm">
                    <strong className="first-letter:uppercase">{slotLabel(interview)}</strong>
                    {interview.participants.length ? `, avec ${interview.participants.map(p => p.name).join(", ")}` : ""}.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                    <Button asChild size="sm" variant={isCallOpen(interview, now) ? "default" : "outline"}>
                        <a href={interview.teamsJoinUrl} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden/> Rejoindre la réunion Teams</a>
                    </Button>
                    <span className="text-xs text-muted-foreground">La personne patiente dans la salle d&apos;attente : faites-la entrer depuis Teams.</span>
                </div>
            </section>
        );
    }

    const open = isCallOpen(interview, now);
    const inThisCall = room?.type === "interview" && room.channelId === interview.id;
    return (
        <section aria-labelledby="application-interview" className="rounded-2xl border border-violet-500/30 bg-violet-500/5 p-4 sm:p-5">
            <h2 id="application-interview" className="text-sm font-semibold">Entretien</h2>
            <p className="mt-1 text-sm">
                <strong className="first-letter:uppercase">{slotLabel(interview)}</strong>
                {interview.participants.length ? `, avec ${interview.participants.map(p => p.name).join(", ")}` : ""}.
            </p>
            {inThisCall && (
                <VideoGrid className="mt-3" tiles={participants.filter(p => !p.support).map(p => ({
                    id: p.peerId, name: p.self ? "Vous" : p.name, stream: videos[p.peerId] ?? null,
                    self: p.self, muted: p.muted, speaking: p.speaking,
                }))}/>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-3">
                {inThisCall ? (
                    <>
                        <Button variant="outline" size="sm" onClick={toggleMute} aria-pressed={muted}>
                            {muted ? <MicOff className="text-red-600" aria-hidden/> : <Mic aria-hidden/>} {muted ? "Réactiver le micro" : "Couper le micro"}
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => void toggleCamera()} aria-pressed={camera}>
                            {camera ? <VideoOff aria-hidden/> : <Video aria-hidden/>} {camera ? "Couper la caméra" : "Activer la caméra"}
                        </Button>
                        <Button variant="destructive" size="sm" onClick={leave}><PhoneOff aria-hidden/> Quitter l&apos;appel</Button>
                    </>
                ) : (
                    <Button size="sm" disabled={!open} onClick={() => join({type: "interview", channelId: interview.id, label: `Entretien : ${applicant}`})}>
                        <Headphones aria-hidden/> Rejoindre l&apos;entretien
                    </Button>
                )}
                {!open && !inThisCall && (
                    <span className="text-xs text-muted-foreground">
                        {now < new Date(interview.startsAt).getTime() ? "L'appel ouvre 15 minutes avant." : "L'appel est fermé."}
                    </span>
                )}
            </div>
        </section>
    );
}
