"use client";

import {Minus, Plus, X} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {cn} from "@/lib/utils";
import type {ReviewerCandidate} from "./reviewer-picker";

type Interviewer = {userId: string; required: boolean};

/**
 * Who holds a recruitment's interviews. By default any one of its pôle's responsables; otherwise
 * a list where each person is required or optional, and how many must be free together: a time is
 * offered only when every required person and enough people in all are free.
 */
export function InterviewerRule({candidates, poleMemberIds, interviewers, min, onChange}: {
    candidates: ReviewerCandidate[];
    poleMemberIds: string[];
    interviewers: Interviewer[];
    min: number;
    onChange: (next: {interviewers: Interviewer[]; min: number}) => void;
}) {
    const custom = interviewers.length > 0;
    const nameOf = (id: string) => candidates.find(c => c.id === id)?.name ?? "Ancien membre";
    const required = interviewers.filter(i => i.required).length;
    const floor = Math.max(1, required);
    const shownMin = Math.min(Math.max(min, floor), Math.max(interviewers.length, 1));
    const others = candidates.filter(c => !interviewers.some(i => i.userId === c.id));

    const set = (list: Interviewer[], nextMin = min) => {
        const low = Math.max(1, list.filter(i => i.required).length);
        onChange({interviewers: list, min: Math.min(Math.max(nextMin, low), Math.max(list.length, 1))});
    };
    const startCustom = () => {
        const ids = poleMemberIds.length ? poleMemberIds : candidates.slice(0, 2).map(c => c.id);
        set(ids.map(userId => ({userId, required: false})), 1);
    };

    const sentence = !custom
        ? poleMemberIds.length
            ? `Une personne parmi les responsables du pôle (${poleMemberIds.map(nameOf).join(", ")}), la moins occupée ce jour-là.`
            : "Choisissez un pôle qui a des responsables, ou des personnes ci-dessous."
        : required === interviewers.length
            ? `Toutes ces personnes ensemble : un moment n'est proposé que si chacune est disponible.`
            : (() => {
                const names = interviewers.filter(i => i.required).map(i => nameOf(i.userId)).join(", ");
                const extra = shownMin - required;
                const others = `${extra} personne${extra > 1 ? "s" : ""} parmi celles qui sont disponibles, les moins occupées ce jour-là`;
                return required
                    ? `À chaque entretien : ${names}${extra > 0 ? `, et ${others}` : ""}.`
                    : `À chaque entretien : ${others}.`;
            })();

    return (
        <div className="space-y-3 rounded-xl border p-3">
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Qui fait passer les entretiens">
                {[{on: !custom, label: "Une personne du pôle", act: () => set([], 1)}, {on: custom, label: "Personnes choisies", act: () => !custom && startCustom()}].map(o => (
                    <button key={o.label} type="button" role="radio" aria-checked={o.on} onClick={o.act}
                            className={cn("rounded-full border px-3 py-1 text-xs font-medium", o.on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>
                        {o.label}
                    </button>
                ))}
            </div>

            {custom && (
                <>
                    <ul className="divide-y rounded-lg border">
                        {interviewers.map((i, index) => (
                            <li key={i.userId} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                                <span className="min-w-0 flex-1 truncate">{nameOf(i.userId)}</span>
                                <Select value={i.required ? "required" : "optional"}
                                        onValueChange={v => set(interviewers.map((x, k) => k === index ? {...x, required: v === "required"} : x))}>
                                    <SelectTrigger className="h-8 w-36" aria-label={`Rôle de ${nameOf(i.userId)} dans l'entretien`}><SelectValue/></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="required">Obligatoire</SelectItem>
                                        <SelectItem value="optional">Si disponible</SelectItem>
                                    </SelectContent>
                                </Select>
                                <Button type="button" size="icon" variant="ghost" className="size-8" aria-label={`Retirer ${nameOf(i.userId)}`}
                                        onClick={() => set(interviewers.filter((_, k) => k !== index))}>
                                    <X aria-hidden/>
                                </Button>
                            </li>
                        ))}
                    </ul>
                    {others.length > 0 && (
                        <Select value="" onValueChange={id => set([...interviewers, {userId: id, required: false}])}>
                            <SelectTrigger className="h-8 w-full sm:w-64" aria-label="Ajouter une personne"><SelectValue placeholder="Ajouter une personne…"/></SelectTrigger>
                            <SelectContent>{others.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
                        </Select>
                    )}
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span>Personnes par entretien, au moins</span>
                        <div className="inline-flex items-center rounded-lg border">
                            <Button type="button" size="icon" variant="ghost" className="size-8" aria-label="Une de moins"
                                    disabled={shownMin <= floor} onClick={() => set(interviewers, shownMin - 1)}><Minus aria-hidden/></Button>
                            <span className="w-8 text-center tabular-nums" aria-live="polite">{shownMin}</span>
                            <Button type="button" size="icon" variant="ghost" className="size-8" aria-label="Une de plus"
                                    disabled={shownMin >= interviewers.length} onClick={() => set(interviewers, shownMin + 1)}><Plus aria-hidden/></Button>
                        </div>
                        <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => set(interviewers.map(i => ({...i, required: true})))}>
                            Toutes obligatoires
                        </Button>
                    </div>
                </>
            )}
            <p className="text-xs text-muted-foreground">{sentence}</p>
        </div>
    );
}
