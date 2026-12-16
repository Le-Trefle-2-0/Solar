import {cn} from "@/lib/utils";
import type {StageKind} from "@/lib/recruitments";

/** The colour of a step, from what it means: received, in progress, interview, retained, declined. */
export const STAGE_TONE: Record<StageKind, string> = {
    new: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
    review: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
    interview: "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
    accepted: "border-main/40 bg-main/15 text-[#3b7037] dark:text-main",
    rejected: "border-border bg-muted text-muted-foreground",
};

export function StageBadge({label, kind, className}: {label: string; kind: StageKind; className?: string}) {
    return (
        <span className={cn("inline-flex h-6 shrink-0 items-center rounded-full border px-2.5 text-xs font-medium", STAGE_TONE[kind], className)}>
            {label}
        </span>
    );
}
