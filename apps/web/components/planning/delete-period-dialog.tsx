'use client';

import {useEffect, useState} from 'react';
import {addDays, format} from 'date-fns';
import {fr} from 'date-fns/locale/fr';
import {CalendarX2} from 'lucide-react';
import {toast} from 'sonner';
import {
    Button,
    DatePicker,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
    Label,
} from '@/components/ui';
import {apiFetch} from '@/lib/api';
import {periodBounds, periodSummary} from '@/lib/planning';
import {errorText} from "@/lib/error-text";

type Preview = { count: number; volunteers: number };

/**
 * Deletes every permanence of a period at once (a closure during the holidays, #328): first how
 * many permanences and registered volunteers it touches, then a confirmation. The volunteers are
 * told by the API. Needs permanence.close.
 */
export function DeletePeriodDialog({defaultFrom, onDeleted}: { defaultFrom: Date; onDeleted: () => void }) {
    const [open, setOpen] = useState(false);
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');
    /** The preview with the period it answers: another period shows "computing" until it arrives. */
    const [loaded, setLoaded] = useState<{ query: string; preview: Preview } | null>(null);
    const [deleting, setDeleting] = useState(false);

    function reset() {
        setFrom(format(defaultFrom, 'yyyy-MM-dd'));
        setTo(format(addDays(defaultFrom, 13), 'yyyy-MM-dd'));
        setLoaded(null);
    }

    const bounds = from && to ? periodBounds(from, to) : null;
    const query = bounds ? `from=${encodeURIComponent(bounds.from.toISOString())}&to=${encodeURIComponent(bounds.to.toISOString())}` : null;

    const preview = loaded && loaded.query === query ? loaded.preview : null;
    const checking = !!query && !preview;

    const fetchPreview = (q: string) => apiFetch(`/v1/events/period?${q}`)
        .then(res => setLoaded({query: q, preview: {count: res.count ?? 0, volunteers: res.volunteers ?? 0}}));

    // The preview follows the dates chosen
    useEffect(() => {
        if (!open || !query) return;
        let current = true;
        apiFetch(`/v1/events/period?${query}`)
            .then(res => { if (current) setLoaded({query, preview: {count: res.count ?? 0, volunteers: res.volunteers ?? 0}}); })
            .catch(e => { if (current) toast.error(errorText(e, "L'aperçu n'a pas pu être chargé.")); });
        return () => { current = false; };
    }, [open, query]);

    async function remove() {
        if (!bounds || !preview?.count) return;
        setDeleting(true);
        try {
            const res = await apiFetch('/v1/events/period/delete', {
                method: 'POST',
                body: JSON.stringify({from: bounds.from.toISOString(), to: bounds.to.toISOString(), expected: preview.count}),
            });
            const n = res.deleted ?? preview.count;
            toast.success(`${n} permanence${n > 1 ? 's' : ''} supprimée${n > 1 ? 's' : ''}`,
                {description: preview.volunteers ? "Les bénévoles inscrit·e·s sont prévenu·e·s." : undefined});
            setOpen(false);
            onDeleted();
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "La suppression n'a pas abouti.");
            // The planning may have changed: show the new count
            setLoaded(null);
            if (query) fetchPreview(query).catch(() => undefined);
        } finally {
            setDeleting(false);
        }
    }

    const invalid = !!from && !!to && to < from;
    const label = (d: string) => format(new Date(`${d}T12:00`), 'EEEE d MMMM yyyy', {locale: fr});

    return (
        <Dialog open={open} onOpenChange={next => {
            if (deleting) return;
            if (next) reset();
            setOpen(next);
        }}>
            <DialogTrigger asChild>
                <Button size="sm" variant="outline" title="Supprimer les permanences d'une période">
                    <CalendarX2 aria-hidden/> <span className="hidden sm:inline">Supprimer une période</span>
                </Button>
            </DialogTrigger>
            <DialogContent className="max-w-[95vw] sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>Supprimer les permanences d&apos;une période</DialogTitle>
                    <DialogDescription>
                        Par exemple une fermeture pendant les vacances. Les permanences sont supprimées avec leurs
                        inscriptions ; pour en garder la trace, annulez-les une à une plutôt.
                    </DialogDescription>
                </DialogHeader>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                        <Label htmlFor="delete-period-from">Du</Label>
                        <DatePicker id="delete-period-from" value={from} onChange={setFrom}/>
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="delete-period-to">Au (inclus)</Label>
                        <DatePicker id="delete-period-to" value={to} min={from} onChange={setTo}/>
                    </div>
                </div>

                <div role="status" aria-live="polite"
                     className="rounded-xl border bg-muted/40 px-4 py-3 text-sm">
                    {invalid ? "La fin de la période doit suivre son début."
                        : checking || !preview ? "Calcul de l'aperçu…"
                            : <>{periodSummary(preview)}{preview.count > 0 && from && to && (
                                <span className="block text-muted-foreground">
                                    Du {label(from)} au {label(to)}. C&apos;est irréversible.
                                </span>
                            )}</>}
                </div>

                <DialogFooter>
                    <Button variant="outline" disabled={deleting} onClick={() => setOpen(false)}>Retour</Button>
                    <Button className="bg-red-600 text-white hover:bg-red-700" onClick={remove}
                            disabled={deleting || checking || invalid || !preview?.count}>
                        {deleting ? 'Suppression…'
                            : preview?.count ? `Supprimer ${preview.count} permanence${preview.count > 1 ? 's' : ''}` : 'Supprimer'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
