'use client';

import {format} from 'date-fns';
import {fr} from 'date-fns/locale/fr';
import {Check, Inbox, X} from 'lucide-react';
import {Button} from '@/components/ui';
import type {PlanningRequest} from '@/lib/interface';
import {slotLabel} from '@/lib/planning';
import type {PlanningActions} from '@/components/planning/use-planning-actions';

/**
 * What waits for a manager, all weeks together: registrations and withdrawals asked after the
 * deadline. Each one is answered here, without opening its permanence.
 */
export function RequestsPanel({requests, actions, onOpenWeek}: {
    requests: PlanningRequest[];
    actions: PlanningActions;
    /** Shows the week of a request's permanence. */
    onOpenWeek: (date: Date) => void;
}) {
    if (!requests.length) return null;

    return (
        <section aria-labelledby="planning-requests" className="rounded-xl border border-orange-300 bg-orange-50/60 p-4 dark:border-orange-900 dark:bg-orange-950/20">
            <h2 id="planning-requests" className="flex items-center gap-2 text-sm font-semibold">
                <Inbox className="size-4 text-orange-700 dark:text-orange-400" aria-hidden/>
                {requests.length} demande{requests.length > 1 ? 's' : ''} à traiter
            </h2>
            <ul className="mt-3 space-y-2">
                {requests.map(r => {
                    const start = new Date(r.event.start);
                    const end = new Date(r.event.end);
                    const join = r.kind === 'join';
                    const full = join && r.slot.registrationsCount >= r.slot.goalCount;
                    const loading = actions.busy === r.registrationId;
                    return (
                        <li key={r.registrationId}
                            className="flex flex-col gap-2 rounded-lg border bg-background p-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0 text-sm">
                                <p>
                                    <span className="font-medium">{r.user.name}</span>{' '}
                                    {join ? "souhaite s'inscrire" : "souhaite se désinscrire"}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    <button type="button" onClick={() => onOpenWeek(start)}
                                            className="underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none">
                                        <span className="capitalize">{format(start, 'EEEE d MMMM', {locale: fr})}</span>
                                    </button>
                                    {' · '}{slotLabel(r.slot, start, end)}
                                    {' · '}{r.slot.registrationsCount}/{r.slot.goalCount}
                                    {full && <span className="font-medium text-orange-800 dark:text-orange-300"> (complet)</span>}
                                </p>
                            </div>
                            <div className="flex shrink-0 gap-2">
                                <Button size="sm" variant="outline" disabled={loading}
                                        onClick={() => join ? actions.answerJoin(r.registrationId, false) : actions.answerLeave(r.registrationId, 'refuse')}>
                                    <X aria-hidden/> Refuser
                                </Button>
                                <Button size="sm" disabled={loading}
                                        onClick={() => join ? actions.answerJoin(r.registrationId, true) : actions.answerLeave(r.registrationId, 'approve')}>
                                    <Check aria-hidden/> Accepter
                                </Button>
                            </div>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
