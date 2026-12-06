'use client';

import {useCallback, useEffect, useMemo, useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {
    addDays,
    addMonths,
    addWeeks,
    differenceInCalendarDays,
    endOfMonth,
    format,
    isSameDay,
    isSameMonth,
    startOfMonth,
    startOfWeek,
} from 'date-fns';
import {fr} from 'date-fns/locale/fr';
import {CalendarCheck, ChevronLeft, ChevronRight, LockKeyhole, Plus} from 'lucide-react';
import {Button, Tabs, TabsList, TabsTrigger} from '@/components/ui';
import {usePermissions} from '@/hooks/use-permissions';
import {useSession} from '@/lib/auth-client';
import {apiFetch} from '@/lib/api';
import {cn} from '@/lib/utils';
import type {EventData, PlanningRequest} from '@/lib/interface';
import {splitRoles, staffing, STAFFING_DOT, TARGET_EXPLANATION, weekDeadline, weekLabel, weekRange} from '@/lib/planning';
import {PermanenceCard, type PlanningViewer} from '@/components/planning/permanence-card';
import {GapsPanel, MinePanel, RequestsPanel, upcomingGaps} from '@/components/planning/requests-panel';
import {CreateEventDialog} from '@/components/planning/create-event-dialog';
import {DeletePeriodDialog} from '@/components/planning/delete-period-dialog';
import {usePlanningActions} from '@/components/planning/use-planning-actions';

type View = 'week' | 'month';

const dayKey = (d: Date | string) => format(new Date(d), 'yyyy-MM-dd');
/** How far ahead the side panel looks (places to fill, my next permanences). */
const AHEAD_DAYS = 21;

/** The month grid: whole weeks around the month (at most 6, the API's limit). */
function monthGrid(anchor: Date) {
    const monthStart = startOfMonth(anchor);
    // Monday 00:00 after the month's last week (not Sunday 23:59 plus a day)
    return {start: startOfWeek(monthStart, {weekStartsOn: 1}), end: addWeeks(startOfWeek(endOfMonth(monthStart), {weekStartsOn: 1}), 1)};
}

/** The period loaded for a view, as the query string of GET /v1/events. */
function rangeQuery(view: View, anchor: Date): string {
    const {start, end} = view === 'week' ? weekRange(anchor) : monthGrid(anchor);
    return `from=${encodeURIComponent(start.toISOString())}&to=${encodeURIComponent(end.toISOString())}`;
}

/** Where registrations stand for the week shown, in one sentence. */
function WeekStatus({weekStart, now, mine}: { weekStart: Date; now: number; mine: number }) {
    const deadline = weekDeadline(weekStart);
    const weekOver = addDays(weekStart, 7).getTime() <= now;
    if (weekOver) return null;
    const open = now < deadline.getTime();
    return (
        <div role="status" className={cn(
            "flex items-start gap-2 rounded-2xl border px-4 py-3 text-sm",
            open ? "border-green-300 bg-green-50 text-green-900 dark:border-green-900 dark:bg-green-950/30 dark:text-green-200"
                : "bg-muted/60 text-muted-foreground",
        )}>
            {open ? <CalendarCheck className="mt-0.5 size-4 shrink-0" aria-hidden/> : <LockKeyhole className="mt-0.5 size-4 shrink-0" aria-hidden/>}
            <p>
                {open
                    ? <>Inscriptions libres jusqu&apos;au <strong>{format(deadline, "EEEE d MMMM 'à' HH'h'mm", {locale: fr})}</strong>.</>
                    : <>Inscriptions closes depuis lundi 12h : chaque inscription ou désinscription est une demande qu&apos;un·e référent·e valide.</>}
                {mine > 0 && <> Vous êtes inscrit·e à {mine} permanence{mine > 1 ? 's' : ''} cette semaine.</>}
            </p>
        </div>
    );
}

/** A day of the week view: its date on the left, its permanences beside it. */
function DayBadge({day, today}: {day: Date; today: boolean}) {
    return (
        <span aria-hidden className={cn(
            "flex size-14 shrink-0 flex-col items-center justify-center rounded-xl border bg-background leading-none",
            "2xl:h-11 2xl:w-full 2xl:flex-row 2xl:gap-2",
            today && "border-main bg-main/15 text-[#3b7037] dark:text-main",
        )}>
            <span className="text-[0.65rem] font-semibold uppercase 2xl:text-xs">{format(day, 'EEE', {locale: fr}).replace('.', '')}</span>
            <span className="text-xl font-bold tabular-nums 2xl:text-lg">{format(day, 'd')}</span>
        </span>
    );
}

/**
 * The planning: a week at a time, where volunteers register (free until Monday 12:00, then by
 * request) and managers answer requests and add people directly; the month view is an overview
 * that opens a week. Beside it: what waits for an answer, the permanences still missing
 * volunteers, and the member's own next permanences.
 */
export function PlanningView() {
    const {data: session} = useSession();
    const {can} = usePermissions();
    const [view, setView] = useState<View>('week');
    // ?date=YYYY-MM-DD (links from the home page): opens that day's week
    const searchParams = useSearchParams();
    const [anchor, setAnchor] = useState(() => {
        const asked = searchParams.get("date");
        const date = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? new Date(`${asked}T12:00:00`) : null;
        return date && !Number.isNaN(date.getTime()) ? date : new Date();
    });
    /** The events of a period, with the query they answer: another period shows "loading" until it arrives. */
    const [loaded, setLoaded] = useState<{ query: string; events: EventData[] } | null>(null);
    /** The coming weeks, for the side panel */
    const [upcoming, setUpcoming] = useState<EventData[]>([]);
    const [requests, setRequests] = useState<PlanningRequest[]>([]);
    const [now, setNow] = useState(() => Date.now());
    const [error, setError] = useState(false);
    const [roles, setRoles] = useState<{ id: string, name: string }[]>([]);
    const [defaultSlots, setDefaultSlots] = useState<{ role: string; goalCount: number; part?: 'first' | 'second' | null }[]>([]);

    const viewer: PlanningViewer = useMemo(() => ({
        id: session?.user?.id,
        roles: splitRoles((session?.user as { role?: string } | undefined)?.role),
        can,
    }), [session?.user, can]);

    const week = weekRange(anchor);
    const monthStart = startOfMonth(anchor);
    const grid = monthGrid(anchor);
    const range = view === 'week' ? week : grid;
    const query = rangeQuery(view, anchor);
    const events = loaded?.query === query ? loaded.events : null;

    const load = useCallback(async () => {
        const from = new Date();
        const to = addDays(from, AHEAD_DAYS);
        try {
            const [list, inbox, ahead] = await Promise.all([
                apiFetch(`/v1/events?${query}`),
                apiFetch('/v1/events/requests').catch(() => ({requests: []})),
                apiFetch(`/v1/events?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`).catch(() => ({events: []})),
            ]);
            setLoaded({query, events: list.events ?? []});
            setRequests(inbox.requests ?? []);
            setUpcoming(ahead.events ?? []);
            setNow(Date.now());
            setError(false);
        } catch {
            setError(true);
        }
    }, [query]);

    useEffect(() => {
        void load();
    }, [load]);

    // Roles for the slots, and the default slots of a new permanence: only for those who edit the planning
    const canCreate = can('permanence.open');
    // Managers see every gap; volunteers, the places in their own roles
    const manages = canCreate || can('permanence.register_other_all') || can('permanence.register_other_user');
    useEffect(() => {
        if (!canCreate) return;
        apiFetch('/v1/admin/roles').then(res => setRoles(res.roles ?? [])).catch(() => undefined);
        apiFetch('/v1/events/default-slots')
            .then(res => setDefaultSlots(Array.isArray(res?.slots) ? res.slots : []))
            .catch(() => undefined);
    }, [canCreate]);

    const actions = usePlanningActions(load);

    const openWeek = (date: Date) => {
        setAnchor(date);
        setView('week');
        window.scrollTo({top: 0, behavior: 'smooth'});
    };
    const move = (delta: number) => setAnchor(view === 'week' ? addWeeks(anchor, delta) : addMonths(anchor, delta));
    const onCreated = (start: Date) => {
        // Show where the new permanences are
        if (start >= range.start && start < range.end) void load();
        else setAnchor(start);
    };

    const byDay = useMemo(() => {
        const map = new Map<string, EventData[]>();
        for (const e of events ?? []) map.set(dayKey(e.start), [...(map.get(dayKey(e.start)) ?? []), e]);
        return map;
    }, [events]);

    // A cancelled permanence needs nobody, and nobody goes to it (#329)
    const takingPlace = useMemo(() => upcoming.filter(e => !e.cancelledAt), [upcoming]);
    const gaps = useMemo(() => upcomingGaps(takingPlace, now, manages ? null : viewer), [takingPlace, now, manages, viewer]);

    const mineThisWeek = view === 'week'
        ? (events ?? []).filter(e => !e.cancelledAt && e.roleSlots.some(s => s.registrations?.some(r => r.userId === viewer.id))).length
        : 0;
    const today = new Date(now);

    return (
        // Laptops (xl): the side panel beside the planning. Large screens (2xl): above it, as a row,
        // so the week has the whole width for its seven columns
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem] 2xl:grid-cols-1">
            {actions.dialog}
            <div className="flex min-w-0 flex-col gap-4">
                {/* Where we are, and how to move */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card px-3 py-2">
                    <div className="flex min-w-0 items-center gap-1">
                        <Button variant="ghost" size="icon" aria-label={view === 'week' ? 'Semaine précédente' : 'Mois précédent'}
                                onClick={() => move(-1)}>
                            <ChevronLeft className="size-5" aria-hidden/>
                        </Button>
                        <Button variant="ghost" size="icon" aria-label={view === 'week' ? 'Semaine suivante' : 'Mois suivant'}
                                onClick={() => move(1)}>
                            <ChevronRight className="size-5" aria-hidden/>
                        </Button>
                        <h2 className="ml-1 truncate text-base font-semibold first-letter:uppercase sm:text-lg" aria-live="polite">
                            {view === 'week' ? weekLabel(week.start) : format(anchor, 'MMMM yyyy', {locale: fr})}
                        </h2>
                        {(view === 'week' ? !isSameDay(week.start, weekRange(today).start) : !isSameMonth(anchor, today)) && (
                            <Button variant="outline" size="sm" className="ml-2" onClick={() => setAnchor(new Date())}>
                                Aujourd&apos;hui
                            </Button>
                        )}
                    </div>
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <Tabs value={view} onValueChange={v => setView(v as View)}>
                            <TabsList>
                                <TabsTrigger value="week">Semaine</TabsTrigger>
                                <TabsTrigger value="month">Mois</TabsTrigger>
                            </TabsList>
                        </Tabs>
                        {can('permanence.close') && (
                            <DeletePeriodDialog defaultFrom={view === 'week' ? week.start : monthStart} onDeleted={() => void load()}/>
                        )}
                        {canCreate && (
                            <CreateEventDialog defaultSlots={defaultSlots} roles={roles}
                                               defaultDate={view === 'week' ? week.start : monthStart}
                                               onCreated={onCreated}/>
                        )}
                    </div>
                </div>

                {error && (
                    <div role="alert" className="flex items-center justify-between gap-3 rounded-2xl border border-destructive/40 p-3 text-sm">
                        Le planning n&apos;a pas pu être chargé.
                        <Button size="sm" variant="outline" onClick={() => void load()}>Réessayer</Button>
                    </div>
                )}

                {view === 'week' && <WeekStatus weekStart={week.start} now={now} mine={mineThisWeek}/>}

                {events === null && !error && <p role="status" className="py-8 text-center text-sm text-muted-foreground">Chargement…</p>}

                {events !== null && view === 'week' && (
                    // A day per row; from 2xl, a day per column with its permanences under it
                    <ol data-tour="planning-week" className="flex flex-col gap-3 2xl:grid 2xl:grid-cols-7 2xl:items-start">
                        {Array.from({length: 7}, (_, i) => addDays(week.start, i)).map(day => {
                            const dayEvents = byDay.get(dayKey(day)) ?? [];
                            const isToday = isSameDay(day, today);
                            const past = addDays(day, 1).getTime() <= now;
                            const label = format(day, 'EEEE d MMMM', {locale: fr});
                            return (
                                <li key={dayKey(day)} aria-label={label}
                                    className={cn("flex gap-3 sm:gap-4 2xl:min-w-0 2xl:flex-col 2xl:gap-2", !dayEvents.length && "items-center 2xl:items-stretch")}>
                                    <DayBadge day={day} today={isToday}/>
                                    {dayEvents.length > 0 ? (
                                        <div className="grid min-w-0 flex-1 gap-3 lg:grid-cols-2 2xl:grid-cols-1">
                                            {dayEvents.map(e => (
                                                <PermanenceCard key={e.id} event={e} viewer={viewer} roles={roles}
                                                                actions={actions} now={now} onChanged={() => void load()}/>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="flex min-h-14 min-w-0 flex-1 items-center justify-between gap-3 rounded-2xl border border-dashed px-4 text-sm text-muted-foreground 2xl:min-h-24 2xl:flex-col 2xl:justify-center 2xl:gap-1 2xl:px-2 2xl:text-center">
                                            <span><span className="sm:hidden">{label.charAt(0).toUpperCase() + label.slice(1)} · </span>Aucune permanence</span>
                                            {canCreate && !past && (
                                                <CreateEventDialog defaultSlots={defaultSlots} roles={roles} defaultDate={day} onCreated={onCreated}
                                                                   trigger={
                                                                       <Button size="sm" variant="ghost" className="text-muted-foreground"
                                                                               aria-label={`Créer une permanence le ${label}`}>
                                                                           <Plus aria-hidden/> <span className="hidden sm:inline">Ajouter</span>
                                                                       </Button>
                                                                   }/>
                                            )}
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                    </ol>
                )}

                {events !== null && view === 'month' && (
                    <div className="rounded-2xl border bg-card p-2 sm:p-3">
                        <div aria-hidden className="mb-1 hidden grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground sm:grid">
                            {['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map(d => <div key={d}>{d}</div>)}
                        </div>
                        <ol className="grid grid-cols-1 gap-1 sm:grid-cols-7">
                            {Array.from({length: differenceInCalendarDays(grid.end, grid.start)}, (_, i) => addDays(grid.start, i))
                                .map(day => {
                                    const dayEvents = byDay.get(dayKey(day)) ?? [];
                                    const inMonth = isSameMonth(day, monthStart);
                                    // Phones: only the days that have permanences
                                    return (
                                        <li key={dayKey(day)} className={cn(
                                            "min-h-24 rounded-xl border bg-background p-1.5 3xl:min-h-32",
                                            !inMonth && "bg-muted/40 text-muted-foreground",
                                            !dayEvents.length && "hidden sm:block",
                                        )}>
                                            <button type="button" onClick={() => openWeek(day)}
                                                    className={cn("mb-1 flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-semibold hover:bg-muted",
                                                        isSameDay(day, today) && "bg-main text-[#1b2a1a] hover:bg-main/80")}
                                                    aria-label={`Semaine du ${format(day, 'EEEE d MMMM', {locale: fr})}`}>
                                                <span className="sm:hidden capitalize">{format(day, 'EEEE d MMMM', {locale: fr})}</span>
                                                <span className="hidden sm:inline">{format(day, 'd')}</span>
                                            </button>
                                            <ul className="space-y-1">
                                                {dayEvents.map(e => {
                                                    const cancelled = !!e.cancelledAt;
                                                    const s = staffing(e);
                                                    const mine = e.roleSlots.some(sl => sl.registrations?.some(r => r.userId === viewer.id));
                                                    const waiting = e.roleSlots.reduce((n, sl) => n + (sl.pendingCount ?? 0) + (sl.withdrawalCount ?? 0), 0);
                                                    return (
                                                        <li key={e.id}>
                                                            <button type="button" onClick={() => openWeek(day)}
                                                                    title={`${format(new Date(e.start), 'HH:mm')}–${format(new Date(e.end), 'HH:mm')} · ${cancelled ? 'annulée' : s.label}`}
                                                                    className={cn("flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-[11px] hover:bg-muted",
                                                                        mine && !cancelled && "bg-main/15 font-medium", cancelled && "opacity-70")}>
                                                                <span aria-hidden className={cn("size-2 shrink-0 rounded-full",
                                                                    cancelled ? "border border-muted-foreground" : STAFFING_DOT[s.tone])}/>
                                                                <span className={cn("tabular-nums", cancelled && "line-through")}>{format(new Date(e.start), "HH'h'mm")}</span>
                                                                <span className="truncate text-muted-foreground">{cancelled ? 'Annulée' : mine ? 'Vous y êtes' : s.label}</span>
                                                                {waiting > 0 && (
                                                                    <span className="ml-auto rounded-full bg-orange-500 px-1.5 text-[10px] font-semibold text-white"
                                                                          aria-label={`${waiting} demande${waiting > 1 ? 's' : ''}`}>{waiting}</span>
                                                                )}
                                                            </button>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        </li>
                                    );
                                })}
                        </ol>
                        {!events.some(e => isSameMonth(new Date(e.start), monthStart)) && (
                            <p className="mt-3 rounded-xl border p-4 text-center text-sm text-muted-foreground sm:hidden">Aucune permanence ce mois-ci.</p>
                        )}
                    </div>
                )}
            </div>

            {/* What to act on: above the planning on a small screen, beside it on a wide one */}
            <aside className="order-first flex flex-col gap-4 xl:order-none 2xl:order-first 2xl:grid 2xl:grid-cols-3 2xl:items-start" aria-label="À traiter et à venir">
                <RequestsPanel requests={requests} actions={actions} onOpenWeek={openWeek}/>
                {manages ? (
                    <GapsPanel title="Sous l'objectif" items={gaps} now={now} onOpenWeek={openWeek}
                               empty="Toutes les permanences des 3 prochaines semaines ont atteint leur objectif."/>
                ) : (
                    <>
                        <MinePanel events={takingPlace} me={viewer.id} now={now} onOpenWeek={openWeek}/>
                        <GapsPanel title="On a besoin de vous" items={gaps} now={now} onOpenWeek={openWeek}
                                   empty="Les permanences des 3 prochaines semaines ont atteint leur objectif dans vos rôles."/>
                    </>
                )}
                {manages && <MinePanel events={takingPlace} me={viewer.id} now={now} onOpenWeek={openWeek}/>}
                {/* What the colours and numbers mean: a target, not a limit */}
                <div className="space-y-1.5 px-1 text-xs text-muted-foreground 2xl:col-span-3">
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="flex items-center gap-1.5"><span aria-hidden className={cn("size-2 rounded-full", STAFFING_DOT.full)}/> Objectif atteint</span>
                        <span className="flex items-center gap-1.5"><span aria-hidden className={cn("size-2 rounded-full", STAFFING_DOT.partial)}/> Sous l&apos;objectif</span>
                        <span className="flex items-center gap-1.5"><span aria-hidden className={cn("size-2 rounded-full", STAFFING_DOT.empty)}/> Un créneau sans personne</span>
                    </p>
                    <p>{TARGET_EXPLANATION}</p>
                </div>
            </aside>
        </div>
    );
}
