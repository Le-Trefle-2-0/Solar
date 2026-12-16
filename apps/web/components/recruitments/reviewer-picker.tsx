"use client";

import {useState} from "react";
import {Search} from "lucide-react";
import {Avatar, AvatarFallback, AvatarImage} from "@/components/ui/avatar";
import {Checkbox} from "@/components/ui/checkbox";
import {Input} from "@/components/ui/input";

export interface ReviewerCandidate {
    id: string;
    name: string;
    image: string | null;
}

/**
 * The responsables of a pôle, among the members allowed to handle applications (their role grants
 * « Traiter les candidatures »). Those who manage the recruitments see every application anyway.
 */
export function ReviewerPicker({candidates, value, onChange}: {
    candidates: ReviewerCandidate[];
    value: string[];
    onChange: (ids: string[]) => void;
}) {
    const [query, setQuery] = useState("");
    if (candidates.length === 0) {
        return (
            <p className="rounded-xl border border-dashed p-3 text-sm text-muted-foreground">
                Aucun membre ne peut encore traiter de candidatures : donnez la permission « Traiter les candidatures » à un rôle
                (Paramètres › Rôles et permissions).
            </p>
        );
    }
    const q = query.trim().toLowerCase();
    const shown = candidates.filter(c => !q || c.name.toLowerCase().includes(q));
    const toggle = (id: string, on: boolean) => onChange(on ? [...value, id] : value.filter(x => x !== id));

    return (
        <div className="rounded-xl border">
            {candidates.length > 8 && (
                <div className="relative border-b">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden/>
                    <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Chercher un membre"
                           aria-label="Chercher un membre" className="h-9 rounded-none border-0 pl-9 shadow-none focus-visible:ring-0"/>
                </div>
            )}
            <ul className="max-h-56 divide-y overflow-y-auto">
                {shown.map(c => (
                    <li key={c.id}>
                        <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted/50">
                            <Checkbox checked={value.includes(c.id)} onCheckedChange={on => toggle(c.id, on === true)}/>
                            <Avatar className="size-7">
                                {c.image && <AvatarImage src={c.image} alt=""/>}
                                <AvatarFallback className="text-xs">{c.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                            </Avatar>
                            <span className="min-w-0 truncate text-sm">{c.name}</span>
                        </label>
                    </li>
                ))}
                {shown.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">Aucun membre ne correspond.</li>}
            </ul>
        </div>
    );
}
