"use client";

import {useState} from "react";
import {toast} from "sonner";
import {Plus, Trash2} from "lucide-react";
import {
    Button,
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    Input,
    Label,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui";
import {saveSetting} from "./save-setting";

export interface RoleSlotSetting {
    role: string;
    goalCount: number;
    part?: "first" | "second";
}

/** The slots a new planning event starts with; every change is saved at once. */
export function PlanningDefaults({initialSlots, roles}: {initialSlots: RoleSlotSetting[]; roles: {id: string; name: string}[]}) {
    const [slots, setSlots] = useState(initialSlots);
    const [saving, setSaving] = useState(false);

    const save = async (next: RoleSlotSetting[]) => {
        const previous = slots;
        setSlots(next);
        setSaving(true);
        try {
            await saveSetting("planning_default_slots", JSON.stringify(next));
        } catch {
            setSlots(previous);
            toast.error("Erreur lors de la mise à jour");
        } finally {
            setSaving(false);
        }
    };

    const change = (index: number, slot: RoleSlotSetting) => save(slots.map((s, i) => i === index ? slot : s));

    return (
        <Card>
            <CardHeader>
                <CardTitle>Créneaux par défaut</CardTitle>
                <CardDescription>
                    Ajoutés à chaque évènement créé au planning : combien de personnes de chaque rôle on cherche, et
                    sur quelle partie de l&apos;évènement. Chaque modification est enregistrée aussitôt.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
                {slots.length === 0 && (
                    <p className="py-4 text-center text-sm text-muted-foreground">Aucun créneau par défaut.</p>
                )}
                {slots.map((slot, index) => (
                    <div key={index} className="flex flex-col items-end gap-3 rounded-lg border bg-muted/30 p-4 md:flex-row">
                        <div className="w-full flex-1 space-y-2">
                            <Label htmlFor={`slot-role-${index}`}>Rôle</Label>
                            <Select value={slot.role} onValueChange={role => change(index, {...slot, role})} disabled={saving}>
                                <SelectTrigger id={`slot-role-${index}`}><SelectValue placeholder="Choisir un rôle"/></SelectTrigger>
                                <SelectContent>
                                    {roles.map(role => <SelectItem key={role.id} value={role.name}>{role.name}</SelectItem>)}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="w-full space-y-2 md:w-32">
                            <Label htmlFor={`slot-goal-${index}`}>Personnes</Label>
                            <Input id={`slot-goal-${index}`} type="number" min={1} value={slot.goalCount || ""} disabled={saving}
                                   onChange={e => {
                                       const goalCount = e.target.value === "" ? 0 : parseInt(e.target.value);
                                       setSlots(slots.map((s, i) => i === index ? {...s, goalCount} : s));
                                   }}
                                   onBlur={e => change(index, {...slot, goalCount: parseInt(e.target.value) || 1})}/>
                        </div>
                        <div className="w-full flex-1 space-y-2">
                            <Label htmlFor={`slot-part-${index}`}>Période</Label>
                            <Select value={slot.part || "none"} disabled={saving}
                                    onValueChange={v => change(index, {...slot, part: v === "none" ? undefined : v as "first" | "second"})}>
                                <SelectTrigger id={`slot-part-${index}`}><SelectValue/></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="none">Tout l&apos;évènement</SelectItem>
                                    <SelectItem value="first">Première moitié</SelectItem>
                                    <SelectItem value="second">Deuxième moitié</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <Button variant="outline" size="icon" disabled={saving}
                                className="shrink-0 border-destructive/20 text-destructive hover:border-destructive/30 hover:bg-destructive/10"
                                aria-label={`Supprimer le créneau ${index + 1}`}
                                onClick={() => save(slots.filter((_, i) => i !== index))}>
                            <Trash2 className="size-4"/>
                        </Button>
                    </div>
                ))}
                <Button variant="outline" className="w-full border-dashed" disabled={saving}
                        onClick={() => save([...slots, {role: roles[0]?.name || "", goalCount: 1}])}>
                    <Plus className="mr-2 size-4"/> Ajouter un créneau
                </Button>
            </CardContent>
        </Card>
    );
}
