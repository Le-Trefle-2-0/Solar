"use client";

import {useMemo, useState} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {CalendarCheck, ExternalLink, Headphones, Loader2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {canChange, isCallOpen, slotDay, slotLabel} from "@/lib/interviews";
import {bookInterview, cancelMyInterview} from "@/app/actions/candidature";

type Slot = {id: string; startsAt: Date; durationMin: number};
type Booked = {startsAt: Date; durationMin: number; teamsJoinUrl?: string | null};

const dayTitle = (d: Date) => new Date(d).toLocaleDateString("fr-FR", {weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris"});
const hour = (d: Date) => new Date(d).toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris"});

/**
 * The person's interview: a day, then a time among those free in the team's availability; once
 * booked, the date, the call (open 15 minutes before) and moving or cancelling it until two hours
 * before.
 */
export function InterviewBooking({id, signature, booked, mailed, teams, durationMin, starts}: {
    id: string;
    signature: string;
    booked: Booked | null;
    /** Held on Microsoft Teams (its link once booked) rather than in Solar's call */
    teams: boolean;
    /** The person gave an address: the confirmation went there */
    mailed: boolean;
    durationMin: number;
    /** The free starts (ISO), soonest first */
    starts: string[];
}) {
    const slots = useMemo<Slot[]>(() => starts.map(iso => ({id: iso, startsAt: new Date(iso), durationMin})), [starts, durationMin]);
    const router = useRouter();
    const [choosing, setChoosing] = useState(!booked);
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const days = useMemo(() => {
        const map = new Map<string, Slot[]>();
        for (const s of slots) map.set(slotDay(s), [...(map.get(slotDay(s)) ?? []), s]);
        return [...map.values()];
    }, [slots]);
    const [dayKey, setDayKey] = useState<string | null>(null);
    const day = days.find(d => slotDay(d[0]) === dayKey) ?? days[0];

    const book = async (slot: Slot) => {
        setBusy(slot.id);
        setError(null);
        const result = await bookInterview(id, signature, slot.id);
        setBusy(null);
        if ("error" in result) setError(result.error);
        else {
            setChoosing(false);
            router.refresh();
        }
    };

    const cancel = async () => {
        setBusy("cancel");
        setError(null);
        const result = await cancelMyInterview(id, signature);
        setBusy(null);
        if ("error" in result) setError(result.error);
        else {
            setChoosing(true);
            router.refresh();
        }
    };

    const changeable = booked ? canChange(booked) : true;

    return (
        <section aria-labelledby="candidature-interview" className="rounded-2xl border border-violet-500/30 bg-card">
            <div className="border-b px-5 py-3">
                <h2 id="candidature-interview" className="text-sm font-semibold">Votre entretien</h2>
                <p className="text-xs text-muted-foreground">
                    {teams
                        ? "Sur Microsoft Teams, avec l'équipe de recrutement : depuis votre navigateur ou l'application, sans compte Microsoft. Heures de Paris."
                        : "En appel dans Solar, depuis ce lien, avec l'équipe de recrutement : le micro, et la caméra si vous le souhaitez. Heures de Paris."}
                </p>
            </div>

            {booked && (
                <div className="space-y-3 p-5">
                    <p className="flex items-start gap-2 text-sm">
                        <CalendarCheck className="mt-0.5 h-4 w-4 shrink-0 text-violet-600" aria-hidden/>
                        <span><strong>{slotLabel(booked)}</strong>.{mailed && " Une confirmation vous a été envoyée par e-mail, avec l'invitation pour votre agenda."}</span>
                    </p>
                    {booked.teamsJoinUrl ? (
                        <div className="flex flex-wrap items-center gap-3">
                            <Button asChild variant={isCallOpen(booked) ? "default" : "outline"}>
                                <a href={booked.teamsJoinUrl} target="_blank" rel="noopener noreferrer">
                                    <ExternalLink aria-hidden/> Rejoindre la réunion Teams
                                </a>
                            </Button>
                            <span className="text-xs text-muted-foreground">Si vous patientez dans la salle d&apos;attente, l&apos;équipe vous fera entrer.</span>
                        </div>
                    ) : (
                        <div className="flex flex-wrap items-center gap-3">
                            <Button asChild variant={isCallOpen(booked) ? "default" : "outline"}>
                                <Link href={`/candidature/${id}/entretien?s=${encodeURIComponent(signature)}`}>
                                    <Headphones aria-hidden/> {isCallOpen(booked) ? "Rejoindre l'entretien" : "Page de l'entretien"}
                                </Link>
                            </Button>
                            {!isCallOpen(booked) && <span className="text-xs text-muted-foreground">L&apos;appel y ouvre 15 minutes avant.</span>}
                        </div>
                    )}
                    {changeable && !choosing && (
                        <div className="flex flex-wrap gap-2">
                            <Button variant="outline" size="sm" onClick={() => setChoosing(true)} disabled={slots.length === 0}>Choisir un autre moment</Button>
                            <Button variant="ghost" size="sm" onClick={cancel} disabled={!!busy}>
                                {busy === "cancel" && <Loader2 className="animate-spin" aria-hidden/>} Annuler l&apos;entretien
                            </Button>
                        </div>
                    )}
                </div>
            )}

            {choosing && (
                <div className="space-y-4 p-5">
                    {slots.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                            Aucun moment n&apos;est proposé pour l&apos;instant. L&apos;équipe en ajoute bientôt : revenez sur ce lien, ou écrivez-lui ci-dessous.
                        </p>
                    ) : (
                        <>
                            <p className="text-sm">{booked ? "Choisissez votre nouveau moment :" : "Choisissez le moment qui vous convient :"}</p>
                            <div role="radiogroup" aria-label="Jour" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
                                {days.map(d => {
                                    const selected = d === day;
                                    const date = new Date(d[0].startsAt);
                                    return (
                                        <button key={slotDay(d[0])} type="button" role="radio" aria-checked={selected} onClick={() => setDayKey(slotDay(d[0]))}
                                                className={cn("flex w-20 shrink-0 flex-col items-center rounded-xl border px-2 py-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                                    selected ? "border-violet-600 bg-violet-600 text-white" : "hover:border-violet-500/50 hover:bg-violet-500/10")}>
                                            <span className="capitalize">{date.toLocaleDateString("fr-FR", {weekday: "short", timeZone: "Europe/Paris"})}</span>
                                            <span className="text-lg font-semibold leading-tight">{date.toLocaleDateString("fr-FR", {day: "numeric", timeZone: "Europe/Paris"})}</span>
                                            <span className="capitalize">{date.toLocaleDateString("fr-FR", {month: "short", timeZone: "Europe/Paris"})}</span>
                                        </button>
                                    );
                                })}
                            </div>
                            {day && (
                                <div>
                                    <p className="mb-2 text-sm font-medium first-letter:uppercase">{dayTitle(day[0].startsAt)} · entretien de {durationMin} min</p>
                                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                                        {day.map(slot => {
                                            const current = !!booked && new Date(booked.startsAt).getTime() === slot.startsAt.getTime();
                                            return (
                                            <button key={slot.id} type="button" disabled={!!busy || current} onClick={() => book(slot)}
                                                    aria-label={current ? `Votre entretien actuel, ${slotLabel(slot)}` : `Réserver le ${slotLabel(slot)}`}
                                                    className={cn("inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border text-sm font-medium tabular-nums transition-colors",
                                                        current ? "border-violet-600 bg-violet-500/15 text-violet-700 dark:text-violet-300"
                                                            : "hover:border-violet-500/50 hover:bg-violet-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60")}>
                                                {busy === slot.id && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden/>}
                                                {hour(slot.startsAt)}
                                            </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                            {booked && <Button variant="ghost" size="sm" onClick={() => setChoosing(false)}>Garder mon entretien</Button>}
                        </>
                    )}
                </div>
            )}
            {error && <p role="alert" className="px-5 pb-5 text-sm text-destructive">{error}</p>}
        </section>
    );
}
