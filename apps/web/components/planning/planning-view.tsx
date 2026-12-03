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
import {CalendarCheck, ChevronLeft, ChevronRight, LockKeyhole} from 'lucide-react';
import {Button, Tabs, TabsList, TabsTrigger} from '@/components/ui';
import {usePermissions} from '@/hooks/use-permissions';
import {useSession} from '@/lib/auth-client';
import {apiFetch} from '@/lib/api';
import {cn} from '@/lib/utils';
import type {EventData, PlanningRequest} from '@/lib/interface';
import {splitRoles, staffing, STAFFING_DOT, weekDeadline, weekLabel, weekRange} from '@/lib/planning';
import {PermanenceCard, type PlanningViewer} from '@/components/planning/permanence-card';
import {RequestsPanel} from '@/components/planning/requests-panel';
import {CreateEventDialog} from '@/components/planning/create-event-dialog';
import {usePlanningActions} from '@/components/planning/use-planning-actions';

type View = 'week' | 'month';

const dayKey = (d: Date | string) => format(new Date(d), 'yyyy-MM-dd');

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
            "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm",
            open ? "border-green-300 bg-green-50 text-green-900 dark:border-green-900 dark:bg-green-950/30 dark:text-green-200"
                : "bg-muted/60 text-muted-foreground",
        )}>
            {open ? <CalendarCheck className="mt-0.5 size-4 shrink-0" aria-hidden/> : <LockKeyhole className="mt-0.5 size-4 shrink-0" aria-hidden/>}
            <p>
                {open
                    ? <>Inscriptions libres jusqu&apos;au <strong>{format(deadline, "EEEE d MMMM 'à' HH'h'mm", {locale: fr})}</strong>.</>
                    : <>Inscriptions closes depuis lundi 12h : chaque inscription ou désinscription est une demande qu&apos;un·e responsable valide.</>}
                {mine > 0 && <> Vous êtes inscrit·e à {mine} permanence{mine > 1 ? 's' : ''} cette semaine.</>}
            </p>
        </div>
    );
}

/**
 * The planning: a week at a time, where volunteers register (free until Monday 12:00, then by
 * request) and managers answer requests and add people directly; the month view is an overview
 * that opens a week.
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
        try {
            const [list, inbox] = await Promise.all([
                apiFetch(`/v1/events?${query}`),
                apiFetch('/v1/events/requests').catch(() => ({requests: []})),
            ]);
            setLoaded({query, events: list.events ?? []});
            setRequests(inbox.requests ?? []);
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
    };
    const move = (delta: number) => setAnchor(view === 'week' ? addWeeks(anchor, delta) : addMonths(anchor, delta));

    const byDay = useMemo(() => {
        const map = new Map<string, EventData[]>();
        for (const e of events ?? []) map.set(dayKey(e.start), [...(map.get(dayKey(e.start)) ?? []), e]);
        return map;
    }, [events]);

    const mineThisWeek = view === 'week'
        ? (events ?? []).filter(e => e.roleSlots.some(s => s.registrations?.some(r => r.userId === viewer.id))).length
        : 0;
    const today = new Date(now);

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1">
                    <Button variant="ghost" size="icon" aria-label={view === 'week' ? 'Semaine précédente' : 'Mois précédent'}
                            onClick={() => move(-1)}>
                        <ChevronLeft className="size-5" aria-hidden/>
                    </Button>
                    <Button variant="ghost" size="icon" aria-label={view === 'week' ? 'Semaine suivante' : 'Mois suivant'}
                            onClick={() => move(1)}>
                        <ChevronRight className="size-5" aria-hidden/>
                    </Button>
                    <h2 className="ml-1 text-lg font-semibold first-letter:uppercase" aria-live="polite">
                        {view === 'week' ? weekLabel(week.start) : format(anchor, 'MMMM yyyy', {locale: fr})}
                    </h2>
                    {(view === 'week' ? !isSameDay(week.start, weekRange(today).start) : !isSameMonth(anchor, today)) && (
                        <Button variant="outline" size="sm" className="ml-2" onClick={() => setAnchor(new Date())}>
                            Aujourd&apos;hui
                        </Button>
                    )}
                </div>
                <div className="flex items-center gap-2">
                    <Tabs value={view} onValueChange={v => setView(v as View)}>
                        <TabsList>
                            <TabsTrigger value="week">Semaine</TabsTrigger>
                            <TabsTrigger value="month">Mois</TabsTrigger>
                        </TabsList>
                    </Tabs>
                    {canCreate && (
                        <CreateEventDialog defaultSlots={defaultSlots} roles={roles}
                                           defaultDate={view === 'week' ? week.start : monthStart}
                                           onCreated={start => {
                                               // Show where the new permanences are
                                               if (start >= range.start && start < range.end) void load();
                                               else setAnchor(start);
                                           }}/>
                    )}
                </div>
            </div>

            <RequestsPanel requests={requests} actions={actions} onOpenWeek={openWeek}/>

            {error && (
                <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-destructive/40 p-3 text-sm">
                    Le planning n&apos;a pas pu être chargé.
                    <Button size="sm" variant="outline" onClick={() => void load()}>Réessayer</Button>
                </div>
            )}

            {view === 'week' && <WeekStatus weekStart={week.start} now={now} mine={mineThisWeek}/>}

            {events === null && !error && <p role="status" className="py-8 text-center text-sm text-muted-foreground">Chargement…</p>}

            {events !== null && view === 'week' && (
                <ol className="flex flex-col gap-5">
                    {Array.from({length: 7}, (_, i) => addDays(week.start, i)).map(day => {
                        const dayEvents = byDay.get(dayKey(day)) ?? [];
                        const isToday = isSameDay(day, today);
                        return (
                            <li key={dayKey(day)} className="space-y-2" aria-label={format(day, 'EEEE d MMMM', {locale: fr})}>
                                <h3 className={cn("flex items-baseline gap-2 text-sm font-semibold", !dayEvents.length && "text-muted-foreground")}>
                                    <span className="capitalize">{format(day, 'EEEE d', {locale: fr})}</span>
                                    {isToday && <span className="rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-medium text-white">Aujourd&apos;hui</span>}
                                    {!dayEvents.length && <span className="text-xs font-normal">· aucune permanence</span>}
                                </h3>
                                {dayEvents.length > 0 && (
                                    <div className="grid gap-3 lg:grid-cols-2">
                                        {dayEvents.map(e => (
                                            <PermanenceCard key={e.id} event={e} viewer={viewer} roles={roles}
                                                            actions={actions} now={now} onChanged={() => void load()}/>
                                        ))}
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ol>
            )}

            {events !== null && view === 'month' && (
                <div>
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
                                        "min-h-24 rounded-lg border p-1.5",
                                        !inMonth && "bg-muted/40 text-muted-foreground",
                                        !dayEvents.length && "hidden sm:block",
                                    )}>
                                        <button type="button" onClick={() => openWeek(day)}
                                                className={cn("mb-1 flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-semibold hover:bg-muted",
                                                    isSameDay(day, today) && "bg-red-600 text-white hover:bg-red-700")}
                                                aria-label={`Semaine du ${format(day, 'EEEE d MMMM', {locale: fr})}`}>
                                            <span className="sm:hidden capitalize">{format(day, 'EEEE d MMMM', {locale: fr})}</span>
                                            <span className="hidden sm:inline">{format(day, 'd')}</span>
                                        </button>
                                        <ul className="space-y-1">
                                            {dayEvents.map(e => {
                                                const s = staffing(e);
                                                const mine = e.roleSlots.some(sl => sl.registrations?.some(r => r.userId === viewer.id));
                                                const waiting = e.roleSlots.reduce((n, sl) => n + (sl.pendingCount ?? 0) + (sl.withdrawalCount ?? 0), 0);
                                                return (
                                                    <li key={e.id}>
                                                        <button type="button" onClick={() => openWeek(day)}
                                                                title={`${format(new Date(e.start), 'HH:mm')}–${format(new Date(e.end), 'HH:mm')} · ${s.label}`}
                                                                className={cn("flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-[11px] hover:bg-muted",
                                                                    mine && "bg-primary/10 font-medium")}>
                                                            <span aria-hidden className={cn("size-2 shrink-0 rounded-full", STAFFING_DOT[s.tone])}/>
                                                            <span className="tabular-nums">{format(new Date(e.start), "HH'h'mm")}</span>
                                                            <span className="truncate text-muted-foreground">{mine ? 'Vous y êtes' : s.label}</span>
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
                        <p className="mt-3 rounded-lg border p-4 text-center text-sm text-muted-foreground sm:hidden">Aucune permanence ce mois-ci.</p>
                    )}
                </div>
            )}
        </div>
    );
}
