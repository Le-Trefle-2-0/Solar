'use client';

import {type ReactNode, useState} from 'react';
import {addDays, format} from 'date-fns';
import {CalendarPlus} from 'lucide-react';
import {toast} from 'sonner';
import {
    Button,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DatePicker,
    DialogTrigger,
    Label,
    Switch,
    TimePicker,
} from '@/components/ui';
import {apiFetch} from '@/lib/api';
import {middleTime, seriesDays, slotsPayload, timeInPermanence, WEEKDAYS, type SlotDraft} from '@/lib/planning';
import {cn} from '@/lib/utils';
import {followPermanence, SlotsEditor} from '@/components/planning/slots-editor';

/** A series may go this far ahead of today. */
const SERIES_DAYS = 365;

type DefaultSlot = { role: string; goalCount: number; part?: 'first' | 'second' | null };

/** The default slots of the settings (whole permanence or a half) as hours of this permanence. */
function draftsFromDefaults(defaults: DefaultSlot[], date: string, startTime: string, endTime: string): SlotDraft[] {
    const middle = middleTime(date, startTime, endTime);
    return defaults.map(s => ({
        role: s.role,
        goalCount: Math.max(1, Number(s.goalCount) || 1),
        from: s.part === 'second' ? middle : startTime,
        to: s.part === 'first' ? middle : endTime,
        taken: 0,
    }));
}

/**
 * Creates a permanence, or a series until a date (a year ahead at most) on the weekdays chosen
 * (#328). Needs permanence.open.
 */
export function CreateEventDialog({defaultSlots, roles, defaultDate, onCreated, trigger}: {
    defaultSlots: DefaultSlot[];
    roles: { id: string, name: string }[];
    /** The day the form starts on (the week shown). */
    defaultDate: Date;
    onCreated: (firstStart: Date) => void;
    /** What opens it (default: the "Nouvelle permanence" button); a day's "+" opens it on that day */
    trigger?: ReactNode;
}) {
    const [open, setOpen] = useState(false);
    /** While saving: how many are created so far. */
    const [progress, setProgress] = useState<number | null>(null);
    const [date, setDate] = useState('');
    const [startTime, setStartTime] = useState('20:00');
    const [endTime, setEndTime] = useState('23:00');
    const [repeat, setRepeat] = useState(false);
    const [until, setUntil] = useState('');
    /** The weekdays of a series (getDay() numbers): every day by default. */
    const [weekdays, setWeekdays] = useState<number[]>(WEEKDAYS.map(w => w.day));
    const [slots, setSlots] = useState<SlotDraft[]>([]);
    const [today, setToday] = useState(() => new Date());

    function reset() {
        const now = new Date();
        const day = defaultDate < now ? now : defaultDate;
        const first = format(day, 'yyyy-MM-dd');
        setToday(now);
        setDate(first);
        setUntil(format(addDays(day, 6), 'yyyy-MM-dd'));
        setRepeat(false);
        setWeekdays(WEEKDAYS.map(w => w.day));
        setProgress(null);
        setSlots(draftsFromDefaults(defaultSlots, first, startTime, endTime));
    }

    const moveTimes = (next: { start: string; end: string }) => {
        setSlots(prev => followPermanence(prev, {start: startTime, end: endTime}, next));
        setStartTime(next.start);
        setEndTime(next.end);
    };

    const lastDay = format(addDays(today, SERIES_DAYS), 'yyyy-MM-dd');
    // A permanence ending at or before its start time ends the next day (e.g. 22:00-01:00)
    const endsNextDay = !!startTime && !!endTime && endTime <= startTime;
    const days = repeat ? (until ? seriesDays(date, until, weekdays) : []) : seriesDays(date, null, []);
    const count = days.length;
    const toggleDay = (day: number) => setWeekdays(prev => prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]);

    async function save() {
        if (!date || !startTime || !endTime) return toast.error("Indiquez la date et les horaires.");
        if (!slots.length) return toast.error("Ajoutez au moins un créneau.");
        if (repeat && !weekdays.length) return toast.error("Choisissez au moins un jour de la semaine.");
        if (count < 1) {
            return toast.error(until < date ? "La fin de la série doit suivre le premier jour."
                : "Aucun des jours choisis ne tombe dans cette période.");
        }
        if (repeat && until > lastDay) {
            return toast.error(`Une série s'arrête au plus tard le ${format(addDays(today, SERIES_DAYS), 'd MMMM yyyy')}.`);
        }

        setProgress(0);
        let created = 0;
        try {
            for (const day of days) {
                const payload = slotsPayload(slots, day, startTime, endTime);
                if ('error' in payload) throw new Error(payload.error);
                const start = new Date(`${day}T${startTime}`);
                let end = timeInPermanence(day, startTime, endTime);
                if (end <= start) end = addDays(end, 1);
                await apiFetch('/v1/events', {
                    method: 'POST',
                    body: JSON.stringify({
                        title: 'Permanence',
                        description: 'Permanence',
                        start: start.toISOString(),
                        end: end.toISOString(),
                        roleSlots: payload.slots,
                    }),
                });
                created++;
                setProgress(created);
            }
            toast.success(created > 1 ? `${created} permanences créées` : "Permanence créée");
            setOpen(false);
        } catch (e) {
            const message = e instanceof Error ? e.message : undefined;
            toast.error(created ? `${created} permanence(s) créée(s), puis une erreur` : "La permanence n'a pas pu être créée.",
                {description: message});
        } finally {
            setProgress(null);
            if (created) onCreated(new Date(`${days[0]}T${startTime}`));
        }
    }

    return (
        <Dialog open={open} onOpenChange={next => {
            if (progress !== null) return;
            if (next) reset();
            setOpen(next);
        }}>
            <DialogTrigger asChild>
                {trigger ?? <Button size="sm"><CalendarPlus aria-hidden/> Nouvelle permanence</Button>}
            </DialogTrigger>
            <DialogContent className="max-w-[95vw] sm:max-w-2xl max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Nouvelle permanence</DialogTitle>
                    <DialogDescription>
                        Les bénévoles s&apos;inscrivent librement jusqu&apos;au lundi 12h de la semaine de la permanence.
                    </DialogDescription>
                </DialogHeader>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                        <Label htmlFor="new-event-date">{repeat ? 'Premier jour' : 'Date'}</Label>
                        <DatePicker id="new-event-date" value={date} onChange={setDate} max={lastDay}/>
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="new-event-start">Début</Label>
                        <TimePicker id="new-event-start" value={startTime} onChange={start => moveTimes({start, end: endTime})}/>
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="new-event-end">Fin</Label>
                        <TimePicker id="new-event-end" value={endTime} onChange={end => moveTimes({start: startTime, end})}/>
                    </div>
                </div>
                {endsNextDay && <p className="text-xs text-muted-foreground">La permanence se termine le lendemain.</p>}

                <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-2">
                        <Switch id="new-event-repeat" checked={repeat} onCheckedChange={setRepeat}/>
                        <Label htmlFor="new-event-repeat">Répéter jusqu&apos;au</Label>
                    </div>
                    {repeat && (
                        <DatePicker aria-label="Dernier jour de la série" className="w-auto" value={until}
                                    min={date} max={lastDay} onChange={setUntil}/>
                    )}
                    {repeat && count > 0 && <span className="text-xs text-muted-foreground">{count} permanence{count > 1 ? 's' : ''}</span>}
                </div>
                {repeat && (
                    <fieldset className="space-y-1.5">
                        <legend className="text-sm font-medium">Les jours</legend>
                        <div className="flex flex-wrap items-center gap-1.5">
                            {WEEKDAYS.map(w => {
                                const on = weekdays.includes(w.day);
                                return (
                                    <button key={w.day} type="button" aria-pressed={on} aria-label={w.name} title={w.name}
                                            onClick={() => toggleDay(w.day)}
                                            className={cn(
                                                "flex size-9 items-center justify-center rounded-full border text-sm font-semibold transition-colors",
                                                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                                on ? "border-main bg-main/20 text-[#3b7037] dark:text-main" : "text-muted-foreground hover:bg-muted",
                                            )}>
                                        {w.short}
                                    </button>
                                );
                            })}
                            <Button type="button" variant="ghost" size="sm" className="text-xs text-muted-foreground"
                                    onClick={() => setWeekdays(weekdays.length === 7 ? [] : WEEKDAYS.map(w => w.day))}>
                                {weekdays.length === 7 ? 'Aucun' : 'Tous'}
                            </Button>
                        </div>
                    </fieldset>
                )}
                {repeat && (
                    <p className="-mt-1 text-xs text-muted-foreground">
                        Jusqu&apos;à un an : le {format(addDays(today, SERIES_DAYS), 'd/MM/yyyy')} au plus tard.
                    </p>
                )}

                <SlotsEditor slots={slots} onChange={setSlots} roles={roles} startTime={startTime} endTime={endTime}
                             idPrefix="new-slot"/>

                <DialogFooter>
                    <Button variant="outline" disabled={progress !== null} onClick={() => setOpen(false)}>Annuler</Button>
                    <Button onClick={save} disabled={progress !== null}>
                        {progress !== null
                            ? `Création… ${progress}/${count}`
                            : count > 1 ? `Créer ${count} permanences` : 'Créer'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
