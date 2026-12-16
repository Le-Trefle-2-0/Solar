"use client";

import {useState} from "react";
import {useRouter} from "next/navigation";
import {toast} from "sonner";
import {Loader2, Pencil, Plus, Trash2, UsersRound} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {deleteCategory, saveCategory} from "@/app/actions/recruitments";
import {type ReviewerCandidate, ReviewerPicker} from "./reviewer-picker";

type Category = {id: string; name: string; memberIds: string[]; recruitmentCount: number};

/**
 * The pôles and their responsables (often a pair): each recruitment belongs to one, whose
 * responsables read its applications and hold its interviews.
 */
export function CategoryManager({categories, candidates}: {categories: Category[]; candidates: ReviewerCandidate[]}) {
    const router = useRouter();
    const [confirm, confirmDialog] = useConfirm();
    const [editing, setEditing] = useState<Category | "new" | null>(null);
    const [name, setName] = useState("");
    const [memberIds, setMemberIds] = useState<string[]>([]);
    const [saving, setSaving] = useState(false);
    const nameOf = (id: string) => candidates.find(c => c.id === id)?.name ?? "Ancien membre";

    const open = (category: Category | "new") => {
        setEditing(category);
        setName(category === "new" ? "" : category.name);
        setMemberIds(category === "new" ? [] : category.memberIds);
    };

    const save = async () => {
        if (!editing) return;
        setSaving(true);
        const result = await saveCategory(editing === "new" ? null : editing.id, {name, memberIds});
        setSaving(false);
        if ("error" in result) return toast.error(result.error);
        toast.success(editing === "new" ? "Pôle créé" : "Pôle enregistré");
        setEditing(null);
        router.refresh();
    };

    const remove = async (category: Category) => {
        if (!await confirm({
            title: `Supprimer le pôle « ${category.name} » ?`,
            description: category.recruitmentCount
                ? `Ses ${category.recruitmentCount} recrutement(s) n'auront plus de responsables, ni d'entretiens réservables, jusqu'à ce qu'on leur donne un autre pôle.`
                : undefined,
            action: "Supprimer",
            destructive: true,
        })) return;
        const result = await deleteCategory(category.id);
        if ("error" in result) toast.error(result.error);
        router.refresh();
    };

    return (
        <section aria-labelledby="poles-title" className="mb-5 rounded-2xl border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                <div>
                    <h2 id="poles-title" className="text-sm font-semibold">Pôles</h2>
                    <p className="text-xs text-muted-foreground">Leurs responsables traitent les candidatures de leurs recrutements et tiennent les entretiens.</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => open("new")}><Plus aria-hidden/> Nouveau pôle</Button>
            </div>
            {categories.length === 0 ? (
                <p className="px-4 py-3 text-sm text-muted-foreground">Aucun pôle : créez-en un, puis rattachez-y vos recrutements.</p>
            ) : (
                <ul className="divide-y">
                    {categories.map(c => (
                        <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                            <UsersRound className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden/>
                            <span className="font-medium">{c.name}</span>
                            <span className="min-w-0 flex-1 truncate text-muted-foreground">
                                {c.memberIds.length ? c.memberIds.map(nameOf).join(", ") : "Aucun responsable"}
                                {" · "}{c.recruitmentCount} recrutement{c.recruitmentCount > 1 ? "s" : ""}
                            </span>
                            <Button size="icon" variant="ghost" className="size-8" onClick={() => open(c)} aria-label={`Modifier le pôle ${c.name}`}><Pencil aria-hidden/></Button>
                            <Button size="icon" variant="ghost" className="size-8" onClick={() => remove(c)} aria-label={`Supprimer le pôle ${c.name}`}><Trash2 aria-hidden/></Button>
                        </li>
                    ))}
                </ul>
            )}

            <Dialog open={!!editing} onOpenChange={o => !o && setEditing(null)}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>{editing === "new" ? "Nouveau pôle" : "Modifier le pôle"}</DialogTitle>
                        <DialogDescription>Ses responsables voient les candidatures de ses recrutements, et les candidats réservent leur entretien sur leurs disponibilités.</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4">
                        <div className="space-y-1.5">
                            <Label htmlFor="pole-name">Nom</Label>
                            <Input id="pole-name" value={name} onChange={e => setName(e.target.value)} maxLength={100} placeholder="Pôle écoute"/>
                        </div>
                        <div className="space-y-1.5">
                            <Label>Responsables</Label>
                            <ReviewerPicker candidates={candidates} value={memberIds} onChange={setMemberIds}/>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setEditing(null)}>Annuler</Button>
                        <Button onClick={save} disabled={!name.trim() || saving}>
                            {saving && <Loader2 className="animate-spin" aria-hidden/>} Enregistrer
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            {confirmDialog}
        </section>
    );
}
