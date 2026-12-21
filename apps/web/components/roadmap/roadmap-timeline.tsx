import {ChevronDown} from "lucide-react";
import {bar, mondays, months, position, type ProjectTask, type TaskStatus, type Timeline} from "@/lib/project-roadmap";
import {cn} from "@/lib/utils";

export const STATUS: Record<TaskStatus, {label: string; bar: string; dot: string}> = {
    done: {label: "Terminé", bar: "bg-emerald-500/70", dot: "bg-emerald-500"},
    active: {label: "En cours", bar: "bg-sky-500", dot: "bg-sky-500"},
    urgent: {label: "Urgent", bar: "bg-red-500", dot: "bg-red-500"},
    long: {label: "En continu", bar: "bg-amber-500/80", dot: "bg-amber-500"},
    todo: {label: "À faire", bar: "bg-muted-foreground/40", dot: "bg-muted-foreground/50"},
};

/** Pixels per day: a version of a few weeks fits a laptop, a longer one scrolls sideways */
const DAY_PX = 26;
const LABEL = "w-64 sm:w-80";

const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", {day: "numeric", month: "long", timeZone: "UTC"});

function Bar({timeline, start, end, className, title}: {timeline: Timeline; start: string | null; end: string | null; className: string; title: string}) {
    const b = bar(timeline, start, end);
    if (!b) return <span className="pl-2 text-xs text-muted-foreground/70">sans date</span>;
    return <span className={cn("absolute top-1/2 h-4 -translate-y-1/2 rounded", className)} style={{left: `${b.left}%`, width: `${b.width}%`}} title={title}/>;
}

function TaskRow({task, timeline, mine}: {task: ProjectTask; timeline: Timeline; mine: boolean}) {
    const s = STATUS[task.status];
    const dates = task.start && task.end ? ` · du ${longDate(task.start)} au ${longDate(task.end)}` : "";
    return (
        <li className="flex h-9 items-center border-b border-border/50">
            <div className={cn(LABEL, "sticky left-0 z-20 flex h-full shrink-0 items-center gap-2 border-r bg-background pl-7 pr-2")}>
                <span className={cn("size-2 shrink-0 rounded-full", s.dot)} aria-label={s.label}/>
                <a href={task.url} target="_blank" rel="noopener noreferrer" title={task.title}
                   className={cn("min-w-0 truncate text-sm underline-offset-2 hover:underline", task.status === "done" && "text-muted-foreground")}>
                    {task.title}
                </a>
                {mine && <span className="shrink-0 rounded bg-primary/10 px-1 text-[10px] font-medium text-primary">Votre signalement</span>}
            </div>
            <div className="relative h-full flex-1">
                <Bar timeline={timeline} start={task.start} end={task.end} className={s.bar} title={`${task.title} — ${s.label}${dates}`}/>
            </div>
        </li>
    );
}

/**
 * One version as a timeline, as the GitHub project's views show it: each feature (parent issue)
 * with its tasks under it, folded or not, a bar per task from its start to its target date,
 * coloured by its status; the milestone's date and today as lines across.
 */
export function RoadmapTimeline({timeline, today, mine}: {timeline: Timeline; today: string; mine: Set<number>}) {
    const days = Math.round((Date.parse(timeline.to) - Date.parse(timeline.from)) / 86_400_000) + 1;
    const todayIn = today >= timeline.from && today <= timeline.to;
    const dueIn = !!timeline.due && timeline.due >= timeline.from && timeline.due <= timeline.to;
    return (
        <div className="overflow-x-auto rounded-lg border">
            <div className="relative" style={{minWidth: `calc(20rem + ${days * DAY_PX}px)`}}>
                {/* The lines across: weeks, the milestone, today (under the labels, which stay in place) */}
                <div className="pointer-events-none absolute inset-y-0 right-0 left-64 sm:left-80" aria-hidden>
                    {mondays(timeline).map(m => <span key={m.left} className="absolute inset-y-0 w-px bg-border/60" style={{left: `${m.left}%`}}/>)}
                    {dueIn && <span className="absolute inset-y-0 w-0.5 bg-emerald-600" style={{left: `${position(timeline, timeline.due!)}%`}}/>}
                    {todayIn && <span className="absolute inset-y-0 w-0.5 bg-red-500" style={{left: `${position(timeline, today)}%`}}/>}
                </div>

                <div className="flex h-12 border-b bg-muted/40">
                    <div className={cn(LABEL, "sticky left-0 z-20 flex shrink-0 items-end border-r bg-muted px-3 pb-1.5 text-xs font-medium text-muted-foreground")}>
                        Fonctionnalités et tâches
                    </div>
                    <div className="relative flex-1 text-xs text-muted-foreground">
                        {months(timeline).map(m => (
                            <span key={m.label} className="absolute top-1 whitespace-nowrap pl-1 font-medium capitalize text-foreground" style={{left: `${m.left}%`}}>{m.label}</span>
                        ))}
                        {mondays(timeline).map(m => <span key={m.left} className="absolute bottom-1 pl-1" style={{left: `${m.left}%`}}>{m.day}</span>)}
                        {dueIn && (
                            <span className="absolute top-1 z-10 -translate-x-1/2 whitespace-nowrap rounded bg-emerald-600 px-1.5 text-[10px] font-medium text-white"
                                  style={{left: `${position(timeline, timeline.due!)}%`}}>
                                {timeline.milestone}
                            </span>
                        )}
                        {todayIn && (
                            <span className="absolute bottom-1 z-10 -translate-x-1/2 rounded bg-red-500 px-1 text-[10px] font-medium text-white"
                                  style={{left: `${position(timeline, today)}%`}}>
                                Aujourd&apos;hui
                            </span>
                        )}
                    </div>
                </div>

                {timeline.groups.map(g => (
                    <details key={g.feature?.number ?? "others"} open className="group/feature">
                        <summary className="flex h-10 cursor-pointer list-none items-center border-b bg-muted/20 [&::-webkit-details-marker]:hidden">
                            <div className={cn(LABEL, "sticky left-0 z-20 flex h-full shrink-0 items-center gap-1.5 border-r bg-muted px-2")}>
                                <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open/feature:rotate-0 -rotate-90" aria-hidden/>
                                {g.feature ? (
                                    <a href={g.feature.url} target="_blank" rel="noopener noreferrer" title={g.feature.title}
                                       className="min-w-0 truncate text-sm font-semibold underline-offset-2 hover:underline">
                                        {g.feature.title}
                                    </a>
                                ) : <span className="text-sm font-semibold">Autres tâches</span>}
                                <span className="ml-auto shrink-0 text-xs text-muted-foreground">{g.done}/{g.tasks.length}</span>
                            </div>
                            <div className="relative h-full flex-1">
                                <Bar timeline={timeline} start={g.start} end={g.end}
                                     className="h-2.5 border border-foreground/30 bg-foreground/10"
                                     title={g.feature?.title ?? "Autres tâches"}/>
                            </div>
                        </summary>
                        <ul>
                            {g.tasks.map(t => <TaskRow key={t.number} task={t} timeline={timeline} mine={mine.has(t.number)}/>)}
                        </ul>
                    </details>
                ))}
            </div>
        </div>
    );
}

export function StatusLegend() {
    return (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Légende">
            {(Object.keys(STATUS) as TaskStatus[]).map(s => (
                <li key={s} className="flex items-center gap-1.5"><span className={cn("h-2.5 w-4 rounded-sm", STATUS[s].bar)}/>{STATUS[s].label}</li>
            ))}
            <li className="flex items-center gap-1.5"><span className="h-3 w-0.5 bg-emerald-600"/>Date prévue de la version</li>
            <li className="flex items-center gap-1.5"><span className="h-3 w-0.5 bg-red-500"/>Aujourd&apos;hui</li>
        </ul>
    );
}
