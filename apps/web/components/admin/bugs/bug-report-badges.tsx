import {type BugKind, type BugStatus, type BugUrgency, KIND_OPTIONS, STATUS_LABELS, URGENCY_OPTIONS} from "@/lib/bug-reports";
import {cn} from "@/lib/utils";

const PILL = "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium";

const URGENCY_STYLE: Record<BugUrgency, string> = {
    HIGH: "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-100",
    MEDIUM: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100",
    LOW: "bg-muted text-muted-foreground",
};

const KIND_STYLE: Record<BugKind, string> = {
    BLOCKING: "border border-red-300 text-red-800 dark:border-red-800 dark:text-red-300",
    ANNOYING: "border border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300",
    IMPROVEMENT: "border border-sky-300 text-sky-800 dark:border-sky-800 dark:text-sky-300",
};

export const STATUS_STYLE: Record<BugStatus, string> = {
    NEW: "bg-primary/10 text-primary",
    IN_PROGRESS: "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-100",
    PLANNED: "bg-violet-100 text-violet-900 dark:bg-violet-900/40 dark:text-violet-100",
    DEFERRED: "bg-muted text-muted-foreground",
    RESOLVED: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100",
};

/** "Urgent", "Important", "Peut attendre", or nothing said (a report sent before the question) */
export function UrgencyBadge({urgency}: {urgency: BugUrgency | null}) {
    if (!urgency) return <span className={cn(PILL, "border border-dashed text-muted-foreground")}>Urgence ?</span>;
    return <span className={cn(PILL, URGENCY_STYLE[urgency])}>{URGENCY_OPTIONS[urgency].short}</span>;
}

/** "Bloquant", "Gênant", "Amélioration", or nothing said */
export function KindBadge({kind}: {kind: BugKind | null}) {
    if (!kind) return <span className={cn(PILL, "border border-dashed text-muted-foreground")}>Type ?</span>;
    return <span className={cn(PILL, KIND_STYLE[kind])}>{KIND_OPTIONS[kind].short}</span>;
}

export function StatusBadge({status}: {status: BugStatus}) {
    return <span className={cn(PILL, STATUS_STYLE[status])}>{STATUS_LABELS[status]}</span>;
}
