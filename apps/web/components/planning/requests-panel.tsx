'use client';

import type {ComponentType, ReactNode} from 'react';
import {format} from 'date-fns';
import {fr} from 'date-fns/locale/fr';
import {CalendarCheck, Check, Inbox, UsersRound, X} from 'lucide-react';
import {Button} from '@/components/ui';
import type {EventData, PlanningRequest} from '@/lib/interface';
import {slotHours, slotLabel} from '@/lib/planning';
import type {PlanningActions} from '@/components/planning/use-planning-actions';
import {cn} from '@/lib/utils';

/** A section of the planning's side panel, in the cards' look. */
export function SideSection({title, icon: Icon, count, tone, collapseWhenEmpty, children}: {
    title: string;
    /** Nothing to show: hidden on a small screen (above the planning), kept on a wide one */
    collapseWhenEmpty?: boolean;
    icon: ComponentType<{className?: string}>;
    count?: number;
    /** "alert": something waits for an answer */
    tone?: 'alert';
    children: ReactNode;
}) {
    const id = `planning-${title.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    return (
        <section aria-labelledby={id}
                 className={cn("overflow-hidden rounded-2xl border bg-card", tone === 'alert' && "border-orange-300 dark:border-orange-900",
                     collapseWhenEmpty && "hidden xl:block")}>
            <div className={cn("flex items-center gap-2 border-b px-4 py-3", tone === 'alert' && "bg-orange-50 dark:bg-orange-950/30")}>
                <Icon className={cn("size-4", tone === 'alert' ? "text-orange-700 dark:text-orange-400" : "text-muted-foreground")}/>
                <h2 id={id} className="flex-1 text-sm font-semibold">{title}</h2>
                {!!count && (
                    <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                        tone === 'alert' ? "bg-orange-500 text-white" : "bg-muted text-muted-foreground")}>{count}</span>
                )}
            </div>
            {children}
        </section>
    );
}

const dayLabel = (d: Date) => format(d, 'EEE d MMM', {locale: fr});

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
        <SideSection title="Demandes à traiter" icon={Inbox} count={requests.length} tone="alert">
            <ul className="divide-y">
                {requests.map(r => {
                    const start = new Date(r.event.start);
                    const end = new Date(r.event.end);
                    const join = r.kind === 'join';
                    const reached = join && r.slot.registrationsCount >= r.slot.goalCount;
                    const loading = actions.busy === r.registrationId;
                    return (
                        <li key={r.registrationId} className="space-y-2 px-4 py-3">
                            <div className="text-sm">
                                <p>
                                    <span className="font-medium">{r.user.name}</span>{' '}
                                    <span className={join ? "text-foreground" : "text-orange-800 dark:text-orange-300"}>
                                        {join ? "veut s'inscrire" : "veut se retirer"}
                                    </span>
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    <button type="button" onClick={() => onOpenWeek(start)}
                                            className="capitalize underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none">
                                        {dayLabel(start)}
                                    </button>
                                    {' · '}{slotLabel(r.slot, start, end)}
                                    {' · '}<span className="tabular-nums">{r.slot.registrationsCount}/{r.slot.goalCount}</span>
                                    {reached && <span className="text-green-700 dark:text-green-400"> · objectif atteint</span>}
                                </p>
                            </div>
                            <div className="flex gap-2">
                                <Button size="sm" variant="outline" className="flex-1" disabled={loading}
                                        onClick={() => join ? actions.answerJoin(r.registrationId, false) : actions.answerLeave(r.registrationId, 'refuse')}>
                                    <X aria-hidden/> {join ? 'Refuser' : 'Garder inscrit·e'}
                                </Button>
                                <Button size="sm" className="flex-1" disabled={loading}
                                        onClick={() => join ? actions.answerJoin(r.registrationId, true) : actions.answerLeave(r.registrationId, 'approve')}>
                                    <Check aria-hidden/> Accepter
                                </Button>
                            </div>
                        </li>
                    );
                })}
            </ul>
        </SideSection>
    );
}

/** A permanence of the coming weeks still below its target, with what is missing. */
type Upcoming = {
    event: EventData;
    start: Date;
    end: Date;
    /** People still missing to reach each slot's target */
    gaps: {label: string; left: number}[];
};

/**
 * Upcoming permanences below their target: every one for managers (`forMember` null), else those
 * in the member's roles where they are not registered yet.
 */
export function upcomingGaps(events: EventData[], now: number, forMember: {id?: string; roles: string[]} | null): Upcoming[] {
    return events
        .filter(e => new Date(e.end).getTime() > now)
        .filter(e => !forMember || !e.roleSlots.some(s => s.registrations?.some(r => r.userId === forMember.id)))
        .map(e => {
            const start = new Date(e.start);
            const end = new Date(e.end);
            return {
                event: e, start, end,
                gaps: e.roleSlots
                    .filter(s => s.registrationsCount < s.goalCount && (!forMember || forMember.roles.includes(s.role)))
                    .map(s => ({label: slotLabel(s, start, end), left: s.goalCount - s.registrationsCount})),
            };
        })
        .filter(u => u.gaps.length > 0)
        .sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Permanences still below their target, soonest first: those that may be cancelled. */
export function GapsPanel({title, items, empty, now, onOpenWeek}: {
    title: string;
    /** When the planning was loaded */
    now: number;
    items: Upcoming[];
    empty: string;
    onOpenWeek: (date: Date) => void;
}) {
    const shown = items.slice(0, 8);
    return (
        <SideSection title={title} icon={UsersRound} count={items.length} collapseWhenEmpty={items.length === 0}>
            {items.length === 0 ? (
                <p className="px-4 py-4 text-sm text-muted-foreground">{empty}</p>
            ) : (
                <ul className="divide-y">
                    {shown.map(u => {
                        const missing = u.gaps.reduce((n, g) => n + g.left, 0);
                        const soon = u.start.getTime() - now < 3 * 86_400_000;
                        return (
                            <li key={u.event.id}>
                                <button type="button" onClick={() => onOpenWeek(u.start)}
                                        className="flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                                    <span title={`Il manque ${missing} personne${missing > 1 ? 's' : ''} pour atteindre l'objectif`}
                                          className={cn("mt-0.5 rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums",
                                        soon ? "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300" : "bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300")}>
                                        −{missing}
                                    </span>
                                    <span className="min-w-0 flex-1 text-sm">
                                        <span className="block font-medium capitalize">
                                            {dayLabel(u.start)} · <span className="tabular-nums">{format(u.start, 'HH:mm')}</span>
                                        </span>
                                        <span className="block truncate text-xs text-muted-foreground">
                                            {u.gaps.map(g => `${g.label} (${g.left})`).join(' · ')}
                                        </span>
                                    </span>
                                </button>
                            </li>
                        );
                    })}
                    {items.length > shown.length && (
                        <li className="px-4 py-2 text-xs text-muted-foreground">Et {items.length - shown.length} autre{items.length - shown.length > 1 ? 's' : ''}</li>
                    )}
                </ul>
            )}
        </SideSection>
    );
}

/** The member's own next permanences, with the state of each registration. */
export function MinePanel({events, me, now, onOpenWeek}: {events: EventData[]; me?: string; now: number; onOpenWeek: (date: Date) => void}) {
    const mine = events.flatMap(e => {
        const start = new Date(e.start);
        const end = new Date(e.end);
        const slot = e.roleSlots.find(s => s.registrations?.some(r => r.userId === me));
        const reg = slot?.registrations.find(r => r.userId === me);
        if (!slot || !reg) return [];
        const hours = slotHours(slot, start, end);
        return [{id: e.id, start, from: hours.from, to: hours.to, role: slot.role, pending: reg.status === 'pending', leaving: !!reg.withdrawalRequested}];
    }).filter(m => m.to.getTime() > now).slice(0, 6);

    return (
        <SideSection title="Mes prochaines permanences" icon={CalendarCheck} count={mine.length} collapseWhenEmpty={mine.length === 0}>
            {mine.length === 0 ? (
                <p className="px-4 py-4 text-sm text-muted-foreground">Aucune dans les 3 prochaines semaines.</p>
            ) : (
                <ul className="divide-y">
                    {mine.map(m => (
                        <li key={m.id}>
                            <button type="button" onClick={() => onOpenWeek(m.start)}
                                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                                <span className="min-w-0 flex-1 text-sm">
                                    <span className="block font-medium capitalize">
                                        {dayLabel(m.from)} · <span className="tabular-nums">{format(m.from, 'HH:mm')}–{format(m.to, 'HH:mm')}</span>
                                    </span>
                                    <span className="block truncate text-xs text-muted-foreground">{m.role}</span>
                                </span>
                                {m.pending && <span className="shrink-0 rounded-full border border-dashed border-orange-400 px-2 py-0.5 text-xs text-orange-800 dark:text-orange-300">En attente</span>}
                                {m.leaving && <span className="shrink-0 rounded-full border border-orange-400 px-2 py-0.5 text-xs text-orange-800 dark:text-orange-300">Départ demandé</span>}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </SideSection>
    );
}
