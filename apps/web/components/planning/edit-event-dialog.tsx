'use client';

import {useState} from 'react';
import {format} from 'date-fns';
import {Pencil} from 'lucide-react';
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
    TimePicker,
} from '@/components/ui';
import {apiFetch} from '@/lib/api';
import type {EventData} from '@/lib/interface';
import {slotHours, slotsPayload, timeInPermanence, type SlotDraft} from '@/lib/planning';
import {followPermanence, SlotsEditor} from '@/components/planning/slots-editor';

const toDrafts = (event: EventData): SlotDraft[] => {
    const start = new Date(event.start);
    const end = new Date(event.end);
    return event.roleSlots.map(s => {
        const {from, to} = slotHours(s, start, end);
        return {
            id: s.id,
            role: s.role,
            goalCount: s.goalCount,
            from: format(from, 'HH:mm'),
            to: format(to, 'HH:mm'),
            taken: s.registrations?.length ?? (s.registrationsCount + (s.pendingCount ?? 0)),
        };
    });
};

/** Changes the date, hours and slots of a permanence (#284). Needs permanence.open. */
export function EditEventDialog({event, roles, onSaved}: {
    event: EventData;
    roles: { id: string, name: string }[];
    onSaved: () => void;
}) {
    const [open, setOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [date, setDate] = useState('');
    const [startTime, setStartTime] = useState('');
    const [endTime, setEndTime] = useState('');
    const [slots, setSlots] = useState<SlotDraft[]>([]);

    function reset() {
        const start = new Date(event.start);
        setDate(format(start, 'yyyy-MM-dd'));
        setStartTime(format(start, 'HH:mm'));
        setEndTime(format(new Date(event.end), 'HH:mm'));
        setSlots(toDrafts(event));
    }

    const moveTimes = (next: { start: string; end: string }) => {
        setSlots(prev => followPermanence(prev, {start: startTime, end: endTime}, next));
        setStartTime(next.start);
        setEndTime(next.end);
    };

    // A permanence ending at or before its start time ends the next day (e.g. 22:00-01:00)
    const endsNextDay = !!startTime && !!endTime && endTime <= startTime;
    const removedWithPeople = toDrafts(event).filter(s => s.taken > 0 && !slots.some(r => r.id === s.id));

    async function save() {
        if (!date || !startTime || !endTime) return toast.error("Indiquez la date et les horaires.");
        if (!slots.length) return toast.error("Gardez au moins un créneau.");
        const payload = slotsPayload(slots, date, startTime, endTime);
        if ('error' in payload) return toast.error(payload.error);
        const start = new Date(`${date}T${startTime}`);
        let end = timeInPermanence(date, startTime, endTime);
        if (end <= start) end = new Date(end.getTime() + 86_400_000);
        setSaving(true);
        try {
            await apiFetch(`/v1/events/${event.id}`, {
                method: 'PUT',
                body: JSON.stringify({start: start.toISOString(), end: end.toISOString(), roleSlots: payload.slots}),
            });
            toast.success("Permanence modifiée");
            setOpen(false);
            onSaved();
        } catch (e) {
            toast.error(e instanceof Error && e.message ? e.message : "La permanence n'a pas pu être modifiée.");
        } finally {
            setSaving(false);
        }
    }

    return (
        <Dialog open={open} onOpenChange={(next) => {
            if (next) reset();
            setOpen(next);
        }}>
            <DialogTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Modifier la permanence" title="Modifier la permanence">
                    <Pencil className="h-4 w-4"/>
                </Button>
            </DialogTrigger>
            <DialogContent className="max-w-[95vw] sm:max-w-2xl max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Modifier la permanence</DialogTitle>
                    <DialogDescription>
                        Les inscrits restent sur leur créneau.
                    </DialogDescription>
                </DialogHeader>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                        <Label htmlFor="edit-event-date">Date</Label>
                        <DatePicker id="edit-event-date" value={date} onChange={setDate}/>
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="edit-event-start">Début</Label>
                        <TimePicker id="edit-event-start" value={startTime} onChange={start => moveTimes({start, end: endTime})}/>
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="edit-event-end">Fin</Label>
                        <TimePicker id="edit-event-end" value={endTime} onChange={end => moveTimes({start: startTime, end})}/>
                    </div>
                </div>
                {endsNextDay && <p className="text-xs text-muted-foreground">La permanence se termine le lendemain.</p>}

                <SlotsEditor slots={slots} onChange={setSlots} roles={roles} startTime={startTime} endTime={endTime}
                             idPrefix="edit-slot"/>
                {removedWithPeople.length > 0 && (
                    <p className="text-xs font-medium text-destructive">
                        Les inscriptions des créneaux retirés seront supprimées
                        ({removedWithPeople.reduce((n, s) => n + s.taken, 0)} personne{removedWithPeople.reduce((n, s) => n + s.taken, 0) > 1 ? 's' : ''}).
                    </p>
                )}

                <DialogFooter>
                    <Button variant="outline" onClick={() => setOpen(false)}>Annuler</Button>
                    <Button onClick={save} disabled={saving}>Enregistrer</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
