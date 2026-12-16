"use client";

import {ArrowDown, ArrowUp, Plus, X} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {newStageId, type RecruitmentStage, STAGE_KIND_LABELS, type StageKind} from "@/lib/recruitments";
import {STAGE_TONE} from "./stage-badge";
import {cn} from "@/lib/utils";

/** What each kind means, beside its choice. */
const KIND_HINTS: Record<Exclude<StageKind, "new">, string> = {
    review: "En cours",
    interview: "Entretien",
    accepted: "Retenue (décision)",
    rejected: "Non retenue (décision)",
};

/**
 * A recruitment's steps: renamed, added, moved, removed. The first one (received) stays first;
 * its kind says what each other one means, whatever its name.
 */
export function StageEditor({stages, onChange}: {stages: RecruitmentStage[]; onChange: (stages: RecruitmentStage[]) => void}) {
    const set = (i: number, patch: Partial<RecruitmentStage>) => onChange(stages.map((s, j) => (j === i ? {...s, ...patch} : s)));
    const swap = (i: number, j: number) => {
        const list = [...stages];
        [list[i], list[j]] = [list[j], list[i]];
        onChange(list);
    };
    const add = () => {
        // Before the decisions
        const at = stages.findIndex(s => s.kind === "accepted" || s.kind === "rejected");
        const stage: RecruitmentStage = {id: newStageId("Nouvelle étape", stages.map(s => s.id)), label: "Nouvelle étape", kind: "review"};
        const list = [...stages];
        list.splice(at < 0 ? list.length : at, 0, stage);
        onChange(list);
    };

    return (
        <div className="space-y-2">
            <ol className="space-y-2">
                {stages.map((s, i) => {
                    const first = i === 0;
                    return (
                        <li key={s.id} className="flex items-center gap-2">
                            <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full border", STAGE_TONE[s.kind])}/>
                            <Input value={s.label} maxLength={40} aria-label={`Nom de l'étape ${i + 1}`}
                                   onChange={e => set(i, {label: e.target.value})} className="h-9 min-w-0 flex-1"/>
                            {first ? (
                                <span className="w-52 shrink-0 px-3 text-xs text-muted-foreground">{STAGE_KIND_LABELS.new} (première étape)</span>
                            ) : (
                                <Select value={s.kind} onValueChange={v => set(i, {kind: v as StageKind})}>
                                    <SelectTrigger className="h-9 w-52 shrink-0" aria-label={`Ce que signifie l'étape « ${s.label} »`}>
                                        <SelectValue/>
                                    </SelectTrigger>
                                    <SelectContent>
                                        {(Object.keys(KIND_HINTS) as (keyof typeof KIND_HINTS)[]).map(k => (
                                            <SelectItem key={k} value={k}>{KIND_HINTS[k]}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            )}
                            <div className="flex shrink-0">
                                <Button type="button" variant="ghost" size="icon" className="h-8 w-8" disabled={i <= 1}
                                        aria-label={`Monter l'étape « ${s.label} »`} onClick={() => swap(i, i - 1)}>
                                    <ArrowUp className="h-4 w-4"/>
                                </Button>
                                <Button type="button" variant="ghost" size="icon" className="h-8 w-8" disabled={first || i === stages.length - 1}
                                        aria-label={`Descendre l'étape « ${s.label} »`} onClick={() => swap(i, i + 1)}>
                                    <ArrowDown className="h-4 w-4"/>
                                </Button>
                                <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                        disabled={first || stages.length <= 3}
                                        aria-label={`Retirer l'étape « ${s.label} »`} onClick={() => onChange(stages.filter((_, j) => j !== i))}>
                                    <X className="h-4 w-4"/>
                                </Button>
                            </div>
                        </li>
                    );
                })}
            </ol>
            <Button type="button" variant="outline" size="sm" onClick={add} disabled={stages.length >= 12}>
                <Plus aria-hidden/> Ajouter une étape
            </Button>
        </div>
    );
}
