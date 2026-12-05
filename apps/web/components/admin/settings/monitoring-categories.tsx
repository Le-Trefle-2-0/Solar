"use client";

import {useState} from "react";
import {toast} from "sonner";
import {Lock, Plus, Trash2} from "lucide-react";
import {Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input} from "@/components/ui";
import {saveSetting} from "./save-setting";

/** "Autres" is always offered in transmissions (added by the API): not a category to manage. */
const isOtherCategory = (c: string) => ["autre", "autres"].includes(c.trim().toLowerCase());

export function MonitoringCategories({initialCategories}: {initialCategories: string[]}) {
    const [categories, setCategories] = useState(initialCategories);
    const [newCategory, setNewCategory] = useState("");
    const [saving, setSaving] = useState(false);

    const update = async (next: string[], done?: string) => {
        setSaving(true);
        try {
            await saveSetting("monitoring_categories", JSON.stringify(next));
            setCategories(next);
            if (done) toast.success(done);
            return true;
        } catch {
            toast.error("Erreur lors de la mise à jour");
            return false;
        } finally {
            setSaving(false);
        }
    };

    const add = async () => {
        const name = newCategory.trim();
        if (!name) return;
        if (isOtherCategory(name)) return toast.error("« Autres » est toujours proposée, inutile de l'ajouter");
        if (categories.includes(name)) return toast.error("Cette catégorie existe déjà");
        if (await update([...categories, name], "Catégorie ajoutée")) setNewCategory("");
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle>Catégories des transmissions</CardTitle>
                <CardDescription>
                    Proposées aux bénévoles quand ils rédigent la transmission d&apos;une écoute. « Autres » est
                    toujours proposée en dernier.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="flex gap-2">
                    <Input placeholder="Nouvelle catégorie (ex. : Solitude, Stress…)" aria-label="Nouvelle catégorie"
                           value={newCategory} onChange={e => setNewCategory(e.target.value)}
                           onKeyDown={e => e.key === "Enter" && add()} disabled={saving}/>
                    <Button onClick={add} disabled={saving || !newCategory.trim()}>
                        <Plus className="mr-2 size-4"/> Ajouter
                    </Button>
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                    {categories.filter(c => !isOtherCategory(c)).map(category => (
                        <div key={category} className="flex items-center justify-between rounded-md border bg-muted/50 p-2">
                            <span className="text-sm">{category}</span>
                            <Button variant="ghost" size="icon"
                                    className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                    aria-label={`Supprimer la catégorie ${category}`} disabled={saving}
                                    onClick={() => update(categories.filter(c => c !== category), "Catégorie supprimée")}>
                                <Trash2 className="size-4"/>
                            </Button>
                        </div>
                    ))}
                    {/* Always offered by the API, cannot be removed */}
                    <div className="flex items-center justify-between rounded-md border border-dashed p-2">
                        <span className="text-sm">Autres</span>
                        <span className="flex h-8 items-center gap-1.5 px-2 text-xs text-muted-foreground">
                            <Lock className="size-3.5" aria-hidden/> Toujours proposée
                        </span>
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}
