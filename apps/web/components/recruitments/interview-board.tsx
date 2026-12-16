"use client";

import {useMemo, useState} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {toast} from "sonner";
import {CalendarPlus, Loader2, Repeat, Trash2, X} from "lucide-react";
import {Button} from "@/components/ui/button";
import {DatePicker} from "@/components/ui/date-picker";
import {TimePicker} from "@/components/ui/time-picker";
import {Label} from "@/components/ui/label";
import {Checkbox} from "@/components/ui/checkbox";
import {Textarea} from "@/components/ui/textarea";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {cn} from "@/lib/utils";
import {parisTime, slotDay, slotEnd} from "@/lib/interviews";
import {applicantName} from "@/lib/recruitments";
import {addAvailability, cancelInterview, deleteAvailability} from "@/app/actions/interviews";

type Availability = {id: string; startsAt: Date; endsAt: Date; seriesId: string | null};
type Interview = {
    id: string;
    startsAt: Date;
    durationMin: number;
    recruitment: string;
    participants: {id: string; name: string}[];
    application: {id: string; firstName: string; lastName: string};
};

const PARIS = "Europe/Paris";
const hour = (d: Date) => new Date(d).toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit", timeZone: PARIS});
const dayTitle = (d: Date) => new Date(d).toLocaleDateString("fr-FR", {weekday: "long", day: "numeric", month: "long", timeZone: PARIS});
const today = () => new Date().toLocaleDateString("sv-SE", {timeZone: PARIS});
/** Monday first, as in France; the values are JavaScript's (0 = Sunday) */
const WEEKDAYS = [{v: 1, l: "L", n: "lundi"}, {v: 2, l: "M", n: "mardi"}, {v: 3, l: "M", n: "mercredi"}, {v: 4, l: "J", n: "jeudi"},
    {v: 5, l: "V", n: "vendredi"}, {v: 6, l: "S", n: "samedi"}, {v: 0, l: "D", n: "dimanche"}];
const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 24 * 3600_000).toISOString().slice(0, 10);

function byDay<T>(items: T[], day: (item: T) => string): T[][] {
    const map = new Map<string, T[]>();
    for (const item of items) map.set(day(item), [...(map.get(day(item)) ?? []), item]);
    return [...map.values()];
}

/**
 * The interviews page: the times this responsable is free (the person books inside them), and the
 * interviews booked in the recruitments they handle, theirs first in mind.
 */
export function InterviewBoard({me, poles, availability, interviews}: {
    me: string;
    poles: {id: string; name: string}[];
    availability: Availability[];
    interviews: Interview[];
}) {
    const router = useRouter();
    const [confirm, confirmDialog] = useConfirm();
    const [day, setDay] = useState("");
    const [from, setFrom] = useState("09:00");
    const [to, setTo] = useState("18:00");
    const [saving, setSaving] = useState(false);
    const [repeat, setRepeat] = useState(false);
    const [weekdays, setWeekdays] = useState<number[]>([]);
    const [until, setUntil] = useState("");
    const [onlyMine, setOnlyMine] = useState(true);
    const [cancelling, setCancelling] = useState<Interview | null>(null);
    const [reason, setReason] = useState("");
    const [now] = useState(() => Date.now());

    const start = parisTime(day, from), end = parisTime(day, to);
    const isMine = (i: Interview) => i.participants.some(p => p.id === me);
    const shown = interviews.filter(i => (!onlyMine || isMine(i)) && slotEnd(i).getTime() > now - 3600_000);
    const interviewDays = useMemo(() => byDay(shown, i => slotDay(i)), [shown]);
    const availabilityDays = useMemo(() => byDay(availability, a => slotDay({startsAt: a.startsAt, durationMin: 0})), [availability]);
    const mine = interviews.filter(isMine);
    // Repeating: the chosen day's weekday at least, until four weeks later by default
    const days = repeat && day ? WEEKDAYS.map(w => w.v).filter(v => (weekdays.length ? weekdays : [weekdayOf(day)]).includes(v)) : [];
    const lastDay = until || (day ? addDays(day, 27) : "");
    const repeatValid = !repeat || (!!day && lastDay >= day);

    const add = async () => {
        if (!start || !end || saving || !repeatValid) return;
        setSaving(true);
        const result = await addAvailability({day, from, to, repeat: repeat ? {weekdays: days, until: lastDay} : null});
        setSaving(false);
        if ("error" in result) toast.error(result.error);
        else {
            toast.success(result.added && result.added > 1 ? `${result.added} disponibilités ajoutées` : "Disponibilité ajoutée");
            router.refresh();
        }
    };

    const remove = async (a: Availability, wholeSeries = false) => {
        const ranges = wholeSeries ? availability.filter(x => x.seriesId === a.seriesId) : [a];
        const inside = mine.filter(i => ranges.some(r => new Date(i.startsAt) >= new Date(r.startsAt) && new Date(i.startsAt) < new Date(r.endsAt))).length;
        if (!await confirm({
            title: wholeSeries ? `Retirer les ${ranges.length} disponibilités de cette série ?` : "Retirer cette disponibilité ?",
            description: inside
                ? `Les ${inside} entretien(s) déjà réservé(s) sur ce moment sont maintenus : annulez-les un par un s'il le faut.`
                : "Plus personne ne pourra y réserver d'entretien.",
            action: "Retirer",
            destructive: true,
        })) return;
        const result = await deleteAvailability(a.id, wholeSeries);
        if ("error" in result) toast.error(result.error);
        router.refresh();
    };

    const cancel = async () => {
        if (!cancelling) return;
        setSaving(true);
        const result = await cancelInterview(cancelling.id, reason);
        setSaving(false);
        if ("error" in result) toast.error(result.error);
        else {
            toast.success("Entretien annulé, la personne est prévenue");
            setCancelling(null);
            router.refresh();
        }
    };

    return (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
            <section aria-labelledby="interviews-title" className="order-2 space-y-4 lg:order-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 id="interviews-title" className="text-sm font-semibold">Entretiens à venir</h2>
                    <div className="flex gap-1.5" role="group" aria-label="Entretiens affichés">
                        {[{v: true, l: "Les miens"}, {v: false, l: "Tous"}].map(o => (
                            <button key={o.l} type="button" aria-pressed={onlyMine === o.v} onClick={() => setOnlyMine(o.v)}
                                    className={cn("rounded-full border px-3 py-1 text-xs font-medium", onlyMine === o.v ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>
                                {o.l}
                            </button>
                        ))}
                    </div>
                </div>
                {interviewDays.length === 0 && (
                    <p className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground">
                        {onlyMine ? "Aucun entretien réservé avec vous pour l'instant." : "Aucun entretien réservé pour l'instant."}
                    </p>
                )}
                {interviewDays.map(list => (
                    <div key={slotDay(list[0])} className="rounded-2xl border bg-card">
                        <h3 className="border-b px-4 py-2.5 text-sm font-semibold first-letter:uppercase">{dayTitle(list[0].startsAt)}</h3>
                        <ul className="divide-y">
                            {list.map(i => {
                                const past = slotEnd(i).getTime() < now;
                                return (
                                    <li key={i.id} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm", past && "opacity-60")}>
                                        <span className="w-28 shrink-0 font-medium tabular-nums">{hour(i.startsAt)} – {hour(slotEnd(i))}</span>
                                        <span className="min-w-0 flex-1">
                                            <Link href={`/app/recruitments/candidatures/${i.application.id}`} className="font-medium text-primary hover:underline">
                                                {applicantName(i.application)}
                                            </Link>
                                            <span className="block truncate text-xs text-muted-foreground">
                                                {i.recruitment} · {i.participants.length
                                                    ? `Avec ${i.participants.map(p => p.id === me ? "vous" : p.name).join(", ")}`
                                                    : "Personne de l'équipe"}
                                            </span>
                                        </span>
                                        {!past && (
                                            <Button variant="ghost" size="sm" onClick={() => { setReason(""); setCancelling(i); }}
                                                    aria-label={`Annuler l'entretien de ${applicantName(i.application)}`}>
                                                <X aria-hidden/> Annuler
                                            </Button>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                ))}
            </section>

            <section aria-labelledby="availability-title" className="order-1 h-fit space-y-4 rounded-2xl border bg-card p-4 lg:sticky lg:top-4 lg:order-2">
                <div>
                    <h2 id="availability-title" className="text-sm font-semibold">Mes disponibilités</h2>
                    <p className="text-xs text-muted-foreground">
                        {poles.length
                            ? `Pour les entretiens de ${poles.map(p => p.name).join(", ")}. Les candidats y choisissent un moment, de la durée prévue par le recrutement.`
                            : "Vous ne faites passer aucun entretien (ni responsable d'un pôle, ni choisi pour un recrutement) : vos disponibilités ne serviraient à rien."}
                    </p>
                </div>
                {poles.length > 0 && (
                    <>
                        <div className="space-y-1.5">
                            <Label htmlFor="availability-day">Jour</Label>
                            <DatePicker id="availability-day" value={day} onChange={setDay} min={today()}/>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1.5">
                                <Label htmlFor="availability-from">De</Label>
                                <TimePicker id="availability-from" value={from} onChange={setFrom} minuteStep={15}/>
                            </div>
                            <div className="space-y-1.5">
                                <Label htmlFor="availability-to">À</Label>
                                <TimePicker id="availability-to" value={to} onChange={setTo} minuteStep={15}/>
                            </div>
                        </div>
                        <div className="space-y-2 rounded-xl border p-3">
                            <div className="flex items-center gap-2">
                                <Checkbox id="availability-repeat" checked={repeat} onCheckedChange={v => setRepeat(v === true)}/>
                                <Label htmlFor="availability-repeat">Répéter</Label>
                            </div>
                            {repeat && (
                                <>
                                    <div className="flex gap-1" role="group" aria-label="Jours de la semaine">
                                        {WEEKDAYS.map(w => {
                                            const on = days.includes(w.v);
                                            return (
                                                <button key={w.v} type="button" aria-pressed={on} aria-label={w.n}
                                                        onClick={() => setWeekdays(on ? days.filter(d => d !== w.v) : [...days, w.v])}
                                                        className={cn("size-8 rounded-full border text-xs font-medium", on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>
                                                    {w.l}
                                                </button>
                                            );
                                        })}
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label htmlFor="availability-until">Jusqu&apos;au</Label>
                                        <DatePicker id="availability-until" value={lastDay} onChange={setUntil} min={day || today()}/>
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        {day ? `Chaque ${days.map(d => WEEKDAYS.find(w => w.v === d)!.n).join(", ").replace(/, ([^,]*)$/, " et $1")}, de ${from} à ${to}, jusqu'au ${new Date(`${lastDay}T12:00:00Z`).toLocaleDateString("fr-FR", {day: "numeric", month: "long"})}.` : "Choisissez d'abord le premier jour."}
                                    </p>
                                </>
                            )}
                        </div>
                        <Button className="w-full" onClick={add} disabled={!start || !end || end <= start || saving || !repeatValid}>
                            {saving ? <Loader2 className="animate-spin" aria-hidden/> : <CalendarPlus aria-hidden/>} Ajouter
                        </Button>
                        <p className="text-xs text-muted-foreground">
                            Heures de Paris. Un entretien se réserve au plus tard 12 heures avant. Une disponibilité qui en touche une autre s&apos;y ajoute.
                        </p>

                        {availabilityDays.length > 0 && (
                            <ul className="space-y-2 border-t pt-3">
                                {availabilityDays.map(list => (
                                    <li key={slotDay({startsAt: list[0].startsAt, durationMin: 0})}>
                                        <p className="text-xs font-semibold text-muted-foreground first-letter:uppercase">{dayTitle(list[0].startsAt)}</p>
                                        <ul>
                                            {list.map(a => (
                                                <li key={a.id} className="flex items-center justify-between gap-2 text-sm">
                                                    <span className="flex-1 tabular-nums">
                                                        {hour(a.startsAt)} – {hour(a.endsAt)}
                                                        {a.seriesId && <Repeat className="ml-1.5 inline h-3 w-3 text-muted-foreground" aria-label="répétée"/>}
                                                    </span>
                                                    {a.seriesId && (
                                                        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => remove(a, true)}
                                                                aria-label={`Retirer toute la série du ${dayTitle(a.startsAt)}`}>
                                                            Toute la série
                                                        </Button>
                                                    )}
                                                    <Button size="icon" variant="ghost" className="size-7" onClick={() => remove(a)}
                                                            aria-label={`Retirer la disponibilité du ${dayTitle(a.startsAt)}, ${hour(a.startsAt)} – ${hour(a.endsAt)}`}>
                                                        <Trash2 className="h-3.5 w-3.5" aria-hidden/>
                                                    </Button>
                                                </li>
                                            ))}
                                        </ul>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </>
                )}
            </section>

            {confirmDialog}
            <Dialog open={!!cancelling} onOpenChange={open => !open && setCancelling(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Annuler l&apos;entretien de {cancelling ? applicantName(cancelling.application) : ""} ?</DialogTitle>
                        <DialogDescription>La personne est prévenue par e-mail, et peut choisir un autre moment s&apos;il en reste.</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-1.5">
                        <Label htmlFor="cancel-reason">Un mot pour elle (facultatif)</Label>
                        <Textarea id="cancel-reason" value={reason} onChange={e => setReason(e.target.value)} maxLength={300}
                                  placeholder="Un empêchement de dernière minute, toutes nos excuses."/>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setCancelling(null)}>Garder l&apos;entretien</Button>
                        <Button variant="destructive" onClick={cancel} disabled={saving}>
                            {saving && <Loader2 className="animate-spin" aria-hidden/>} Annuler l&apos;entretien
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
