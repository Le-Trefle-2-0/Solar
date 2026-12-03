"use client";

import {useState} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {Switch} from "@/components/ui/switch";
import {GripVertical, Plus, Trash2} from "lucide-react";
import {RecruitmentField} from "@/lib/recruitments";
import {cn} from "@/lib/utils";

interface FieldManagerProps {
    fields: RecruitmentField[];
    onChange: (fields: RecruitmentField[]) => void;
}

export const FIELD_TYPES: {value: string; label: string}[] = [
    {value: "text", label: "Texte court"},
    {value: "textarea", label: "Texte long"},
    {value: "email", label: "Adresse e-mail"},
    {value: "number", label: "Nombre"},
];

/** The field's key in the answers, from its label: "Vos disponibilités" → "vos_disponibilites" */
const generateId = (label: string) => label
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");

/**
 * The questions of the application form: one row each, reordered by dragging its handle (or Alt +
 * ↑ / ↓ on the handle, as for the roles). Only the handle starts a drag, so selecting text in a
 * question never moves it.
 */
export function FieldManager({fields, onChange}: FieldManagerProps) {
    const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
    /** The row whose handle is pressed: the only one that may be dragged */
    const [armed, setArmed] = useState<number | null>(null);

    const addField = () => {
        onChange([
            ...fields,
            {name: `field_${fields.length + 1}`, label: "Nouvelle question", type: "text", required: false, min: null, minUnit: "chars"},
        ]);
    };

    const removeField = (index: number) => onChange(fields.filter((_, i) => i !== index));

    const updateField = (index: number, updates: Partial<RecruitmentField>) => {
        const next = [...fields];
        next[index] = {...next[index], ...updates};
        onChange(next);
    };

    /** One place up (-1) or down (+1), from the keyboard */
    const moveField = (index: number, delta: -1 | 1) => {
        const target = index + delta;
        if (target < 0 || target >= fields.length) return;
        const next = [...fields];
        const [moved] = next.splice(index, 1);
        next.splice(target, 0, moved);
        onChange(next);
        // The handle follows its question
        requestAnimationFrame(() => document.getElementById(`field-handle-${target}`)?.focus());
    };

    const onDragStart = (e: React.DragEvent, index: number) => {
        setDraggedIndex(index);
        e.dataTransfer.effectAllowed = "move";
    };

    const onDragOver = (e: React.DragEvent, index: number) => {
        e.preventDefault();
        if (draggedIndex === null || draggedIndex === index) return;
        const next = [...fields];
        const [moved] = next.splice(draggedIndex, 1);
        next.splice(index, 0, moved);
        setDraggedIndex(index);
        onChange(next);
    };

    const onDragEnd = () => {
        setDraggedIndex(null);
        setArmed(null);
    };

    return (
        <div className="space-y-2">
            {fields.length === 0 && (
                <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                    Aucune question : le formulaire sera vide.
                </p>
            )}
            <ol className="space-y-2">
                {fields.map((field, index) => {
                    const textual = field.type === "text" || field.type === "textarea";
                    const name = field.label || `Question ${index + 1}`;
                    return (
                        <li
                            key={index}
                            draggable={armed === index}
                            onDragStart={(e) => onDragStart(e, index)}
                            onDragOver={(e) => onDragOver(e, index)}
                            onDragEnd={onDragEnd}
                            className={cn("rounded-xl border bg-background p-3 transition-all",
                                draggedIndex === index ? "border-dashed border-primary bg-primary/5 opacity-50" : "hover:border-foreground/20")}
                        >
                            <div className="flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    id={`field-handle-${index}`}
                                    aria-label={`Déplacer « ${name} », question ${index + 1} sur ${fields.length}. Alt et flèches haut ou bas pour la déplacer.`}
                                    title="Faire glisser pour réorganiser"
                                    className="flex h-9 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground/60 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
                                    onPointerDown={() => setArmed(index)}
                                    onPointerUp={() => setArmed(null)}
                                    onKeyDown={(e) => {
                                        if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                                        e.preventDefault();
                                        moveField(index, e.key === "ArrowUp" ? -1 : 1);
                                    }}
                                >
                                    <GripVertical className="h-4 w-4" aria-hidden/>
                                </button>

                                <Label htmlFor={`field-label-${index}`} className="sr-only">Intitulé de la question {index + 1}</Label>
                                <Input
                                    id={`field-label-${index}`}
                                    value={field.label}
                                    onChange={(e) => {
                                        const label = e.target.value;
                                        updateField(index, {label, name: generateId(label) || field.name});
                                    }}
                                    placeholder="Intitulé de la question"
                                    className="h-9 min-w-0 flex-1 basis-48 text-sm font-medium"
                                />

                                <div className="flex flex-wrap items-center gap-2">
                                    <Select value={field.type} onValueChange={(value) => updateField(index, {type: value})}>
                                        <SelectTrigger className="h-9 w-36 text-sm" aria-label={`Type de réponse à « ${name} »`}>
                                            <SelectValue/>
                                        </SelectTrigger>
                                        <SelectContent>
                                            {FIELD_TYPES.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                                        </SelectContent>
                                    </Select>

                                    <label htmlFor={`field-required-${index}`}
                                           className="flex h-9 cursor-pointer items-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted">
                                        <Switch id={`field-required-${index}`} checked={field.required}
                                                onCheckedChange={(checked) => updateField(index, {required: checked})}/>
                                        Obligatoire
                                    </label>

                                    <Button type="button" variant="ghost" size="icon"
                                            aria-label={`Supprimer « ${name} »`}
                                            onClick={() => removeField(index)}
                                            className="h-9 w-9 text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
                                        <Trash2 className="h-4 w-4" aria-hidden/>
                                    </Button>
                                </div>
                            </div>

                            {/* Text answers only: how long they must be at least */}
                            {textual && (
                                <div className="mt-2 flex flex-wrap items-center gap-2 pl-8 text-sm text-muted-foreground">
                                    <Label htmlFor={`field-min-${index}`} className="font-normal">Longueur minimale</Label>
                                    <Input
                                        id={`field-min-${index}`}
                                        type="number"
                                        min={0}
                                        inputMode="numeric"
                                        value={field.min || ""}
                                        onChange={(e) => updateField(index, {min: e.target.value ? parseInt(e.target.value) : null})}
                                        placeholder="aucune"
                                        className="h-8 w-20 text-sm"
                                    />
                                    <Select value={field.minUnit || "chars"}
                                            onValueChange={(value: "chars" | "words") => updateField(index, {minUnit: value})}>
                                        <SelectTrigger className="h-8 w-32 text-sm" aria-label={`Unité de la longueur minimale de « ${name} »`}>
                                            <SelectValue/>
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="chars">caractères</SelectItem>
                                            <SelectItem value="words">mots</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                            )}
                        </li>
                    );
                })}
            </ol>

            <Button type="button" variant="outline" onClick={addField}
                    className="h-11 w-full border-dashed text-muted-foreground hover:text-foreground">
                <Plus className="h-4 w-4" aria-hidden/> Ajouter une question
            </Button>
        </div>
    );
}
