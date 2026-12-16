"use client";

import {useMemo, useState} from "react";
import Link from "next/link";
import {CalendarClock, Inbox, MailOpen, MessageSquareText, Search} from "lucide-react";
import {Input} from "@/components/ui/input";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {cn} from "@/lib/utils";
import {applicantName, STAGE_KIND_LABELS, STAGE_KINDS, type StageKind, stageOf} from "@/lib/recruitments";
import type {HandledRecruitment} from "@/lib/recruitmentQueries";
import {StageBadge} from "./stage-badge";

export interface ApplicationRow {
    id: string;
    recruitmentId: string;
    firstName: string;
    lastName: string;
    email: string;
    stage: string;
    createdAt: Date;
    updatedAt: Date;
    withdrawnAt: Date | null;
    notes: number;
    /** The person wrote last */
    awaitsAnswer: boolean;
    interviewAt: Date | null;
}

const ALL = "all";

/**
 * The applications, by step. One recruitment chosen: its own steps. All of them: the steps grouped
 * by what they mean (received, in progress, interview, retained, declined), whatever their names.
 */
export function ApplicationsClient({recruitments, applications, initialRecruitment}: {
    recruitments: HandledRecruitment[];
    applications: ApplicationRow[];
    initialRecruitment: string | null;
}) {
    const [recruitmentId, setRecruitmentId] = useState<string>(initialRecruitment ?? (recruitments.length === 1 ? recruitments[0].id : ALL));
    const [filter, setFilter] = useState<string>(ALL);
    const [query, setQuery] = useState("");

    const byId = useMemo(() => new Map(recruitments.map(r => [r.id, r])), [recruitments]);
    const chosen = recruitmentId === ALL ? null : byId.get(recruitmentId) ?? null;

    /** An application's step, read in its own recruitment. */
    const stageFor = (a: ApplicationRow) => stageOf(byId.get(a.recruitmentId)?.stages ?? [], a.stage);

    const inRecruitment = applications.filter(a => !chosen || a.recruitmentId === chosen.id);
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matching = inRecruitment.filter(a => {
        const text = `${a.firstName} ${a.lastName} ${a.email}`.toLowerCase();
        return words.every(w => text.includes(w));
    });

    // The filter chips: this recruitment's steps, or the kinds of step
    const chips: {id: string; label: string; kind: StageKind; count: number}[] = chosen
        ? chosen.stages.map(s => ({id: s.id, label: s.label, kind: s.kind, count: matching.filter(a => a.stage === s.id).length}))
        : STAGE_KINDS.map(k => ({id: `kind:${k}`, label: STAGE_KIND_LABELS[k], kind: k, count: matching.filter(a => stageFor(a).kind === k).length}));
    const activeFilter = chips.some(c => c.id === filter) ? filter : ALL;
    const shown = matching.filter(a => activeFilter === ALL
        || (activeFilter.startsWith("kind:") ? stageFor(a).kind === activeFilter.slice(5) : a.stage === activeFilter));

    if (recruitments.length === 0) {
        return (
            <div className="rounded-2xl border-2 border-dashed py-16 text-center">
                <Inbox className="mx-auto h-10 w-10 text-muted-foreground/40" aria-hidden/>
                <p className="mt-3 font-medium">Aucun recrutement à traiter</p>
                <p className="text-sm text-muted-foreground">Vous n&apos;êtes recruteur·rice d&apos;aucun recrutement pour le moment.</p>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row">
                {recruitments.length > 1 && (
                    <Select value={recruitmentId} onValueChange={v => { setRecruitmentId(v); setFilter(ALL); }}>
                        <SelectTrigger className="sm:w-72" aria-label="Recrutement">
                            <SelectValue/>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ALL}>Tous les recrutements</SelectItem>
                            {recruitments.map(r => (
                                <SelectItem key={r.id} value={r.id}>{r.title}{r.enabled ? "" : " (fermé)"}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                )}
                <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden/>
                    <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Nom ou adresse e-mail"
                           aria-label="Chercher une candidature" className="pl-9"/>
                </div>
            </div>

            <div role="group" aria-label="Étape" className="flex flex-wrap gap-1.5">
                <FilterChip active={activeFilter === ALL} onClick={() => setFilter(ALL)} label="Toutes" count={matching.length}/>
                {chips.map(c => (
                    <FilterChip key={c.id} active={activeFilter === c.id} onClick={() => setFilter(c.id)} label={c.label} count={c.count}/>
                ))}
            </div>

            {shown.length === 0 ? (
                <div className="rounded-2xl border border-dashed py-12 text-center text-sm text-muted-foreground">
                    {applications.length === 0 ? "Aucune candidature reçue pour le moment." : "Aucune candidature ne correspond."}
                </div>
            ) : (
                <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
                    {shown.map(a => {
                        const stage = stageFor(a);
                        return (
                            <li key={a.id}>
                                <Link href={`/app/recruitments/candidatures/${a.id}`}
                                      className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none">
                                    <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold uppercase text-muted-foreground">
                                        {(a.firstName[0] ?? "") + (a.lastName[0] ?? "") || "?"}
                                    </span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate font-medium">{applicantName(a)}</span>
                                        <span className="block truncate text-xs text-muted-foreground">
                                            {!chosen && <>{byId.get(a.recruitmentId)?.title} · </>}
                                            Reçue le {new Date(a.createdAt).toLocaleDateString("fr-FR", {day: "numeric", month: "short", year: "numeric"})}
                                        </span>
                                    </span>
                                    {a.awaitsAnswer && (
                                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 text-xs font-medium text-sky-700 dark:text-sky-300">
                                            <MailOpen className="h-3.5 w-3.5" aria-hidden/> À répondre
                                        </span>
                                    )}
                                    {a.interviewAt && !a.withdrawnAt && (
                                        <span className="hidden shrink-0 items-center gap-1 text-xs text-muted-foreground md:flex">
                                            <CalendarClock className="h-3.5 w-3.5" aria-hidden/>
                                            {new Date(a.interviewAt).toLocaleString("fr-FR", {weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"})}
                                        </span>
                                    )}
                                    {a.notes > 0 && (
                                        <span className="hidden shrink-0 items-center gap-1 text-xs text-muted-foreground sm:flex"
                                              title={a.notes === 1 ? "1 note" : `${a.notes} notes`}>
                                            <MessageSquareText className="h-3.5 w-3.5" aria-hidden/> {a.notes}
                                            <span className="sr-only">{a.notes === 1 ? " note" : " notes"}</span>
                                        </span>
                                    )}
                                    {a.withdrawnAt
                                        ? <span className="inline-flex h-6 shrink-0 items-center rounded-full border border-dashed px-2.5 text-xs text-muted-foreground">Retirée</span>
                                        : <StageBadge label={stage.label} kind={stage.kind}/>}
                                </Link>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}

function FilterChip({active, onClick, label, count}: {active: boolean; onClick: () => void; label: string; count: number}) {
    return (
        <button type="button" onClick={onClick} aria-pressed={active}
                className={cn("inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active ? "border-foreground/20 bg-foreground text-background" : "bg-card text-muted-foreground hover:text-foreground")}>
            {label}
            <span className={cn("text-xs tabular-nums", active ? "text-background/70" : "text-muted-foreground")}>{count}</span>
        </button>
    );
}
