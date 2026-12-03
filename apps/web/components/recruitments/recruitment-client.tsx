"use client";

import {useState} from "react";
import {useConfirm} from "@/components/ui/confirm-dialog";
import type {Recruitment} from "../../../../generated/prisma";
import {Button} from "@/components/ui/button";
import * as Icons from "lucide-react";
import {BellRing, Edit, Plus, Trash2, Users} from "lucide-react";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {RecruitmentDialog} from "./recruitment-dialog";
import {deleteRecruitment, getWaitingCount, toggleRecruitment} from "@/app/actions/recruitments";
import {openingWarning, waitingLabel} from "@/lib/recruitments";
import {toast} from "sonner";
import {Badge} from "@/components/ui/badge";
import {Switch} from "@/components/ui/switch";

/** A recruitment with how many people wait for it to open (#327). */
export type RecruitmentRow = Recruitment & { waitingCount: number };

interface RecruitmentClientProps {
    initialData: RecruitmentRow[];
}

export function RecruitmentClient({initialData}: RecruitmentClientProps) {
    const [confirm, confirmDialog] = useConfirm();
    const [recruitments, setRecruitments] = useState<RecruitmentRow[]>(initialData);
    const [isDialogOpen, setIsDialogOpen] = useState(false);
    const [editingRecruitment, setEditingRecruitment] = useState<RecruitmentRow | null>(null);

    const handleAdd = () => {
        setEditingRecruitment(null);
        setIsDialogOpen(true);
    };

    const handleEdit = (recruitment: RecruitmentRow) => {
        setEditingRecruitment(recruitment);
        setIsDialogOpen(true);
    };

    const handleDelete = async (id: string) => {
        if (!await confirm({title: "Supprimer ce recrutement ?", action: "Supprimer", destructive: true})) return;

        try {
            const result = await deleteRecruitment(id);
            if (result.success) {
                toast.success("Recrutement supprimé");
                setRecruitments(recruitments.filter((r) => r.id !== id));
            }
        } catch (error) {
            toast.error("Erreur lors de la suppression");
        }
    };

    const handleSave = (recruitment: RecruitmentRow) => {
        if (editingRecruitment) {
            setRecruitments(recruitments.map((r) => (r.id === recruitment.id ? recruitment : r)));
        } else {
            setRecruitments([recruitment, ...recruitments]);
        }
    };

    const handleToggle = async (id: string, enabled: boolean) => {
        if (enabled) {
            // Opening e-mails everyone waiting at once: say how many first (#327)
            const title = recruitments.find(r => r.id === id)?.title ?? "";
            let count: number;
            try {
                count = await getWaitingCount(id);
            } catch {
                toast.error("Impossible de savoir combien de personnes attendent l'ouverture");
                return;
            }
            if (!await confirm({
                title: `Ouvrir le recrutement « ${title} » ?`,
                description: openingWarning(count),
                action: "Ouvrir le recrutement",
            })) return;
        }
        try {
            const result = await toggleRecruitment(id, enabled);
            setRecruitments(recruitments.map((r) => (r.id === id ? result : r)));
            toast.success(enabled ? "Recrutement ouvert" : "Recrutement fermé");
        } catch (error) {
            toast.error("Erreur lors du changement d'état");
        }
    };

    return (
        <div className="space-y-4">
            {confirmDialog}
            <div className="flex justify-end">
                <Button onClick={handleAdd}>
                    <Plus className="mr-2 h-4 w-4"/> Publier un recrutement
                </Button>
            </div>

            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {recruitments.map((recruitment) => {
                    const Icon = (Icons as any)[recruitment.icon || "Users"] || Icons.Users;
                    return (
                        <Card key={recruitment.id} className="flex flex-col p-4">
                            <CardHeader className="p-0">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-3">
                                        <div className="p-2 bg-primary/10 rounded-lg text-primary">
                                            <Icon className="h-5 w-5"/>
                                        </div>
                                        <div className="flex flex-col">
                                            <CardTitle
                                                className="line-clamp-1 text-base font-semibold">{recruitment.title}</CardTitle>
                                            <div className="mt-1">
                                                {recruitment.enabled ? (
                                                    <Badge variant="default"
                                                           className="bg-primary/20 text-primary border-primary/20 hover:bg-primary/30 text-[10px] py-0 h-4">Actif</Badge>
                                                ) : (
                                                    <Badge variant="destructive"
                                                           className="bg-destructive/20 text-destructive border-destructive/20 hover:bg-destructive/30 text-[10px] py-0 h-4">Inactif</Badge>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <div className="flex items-center">
                                            <Switch
                                                id={`toggle-${recruitment.id}`}
                                                aria-label={`Recrutement « ${recruitment.title} » ouvert`}
                                                checked={recruitment.enabled}
                                                onCheckedChange={(checked) => handleToggle(recruitment.id, checked)}
                                            />
                                        </div>
                                        <div className="flex items-center gap-1">
                                            <Button variant="ghost" size="icon" className="h-8 w-8"
                                                    aria-label={`Modifier le recrutement « ${recruitment.title} »`}
                                                    onClick={() => handleEdit(recruitment)}>
                                                <Edit className="h-4 w-4"/>
                                            </Button>
                                            <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive"
                                                    aria-label={`Supprimer le recrutement « ${recruitment.title} »`}
                                                    onClick={() => handleDelete(recruitment.id)}>
                                                <Trash2 className="h-4 w-4"/>
                                            </Button>
                                        </div>
                                    </div>
                                </div>
                                <CardDescription className="line-clamp-2 mt-3 text-sm">
                                    {recruitment.description}
                                </CardDescription>
                            </CardHeader>
                            <CardContent className="flex-1 p-0 mt-3">
                                <div className="text-xs text-muted-foreground">
                                    Créé le {new Date(recruitment.createdAt).toLocaleDateString()}
                                </div>
                                {!recruitment.enabled && (
                                    <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"
                                         title="Chacune recevra un e-mail de rappel à l'ouverture">
                                        <BellRing aria-hidden className="h-3.5 w-3.5"/>
                                        {waitingLabel(recruitment.waitingCount)}
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    );
                })}

                {recruitments.length === 0 && (
                    <div className="col-span-full py-20 text-center border-2 border-dashed rounded-xl">
                        <Users className="mx-auto h-12 w-12 text-muted-foreground opacity-20"/>
                        <h3 className="mt-4 text-lg font-semibold">Aucun recrutement publié</h3>
                        <p className="text-muted-foreground">Commencez par en créer un nouveau.</p>
                        <Button variant="outline" className="mt-4" onClick={handleAdd}>
                            <Plus className="mr-2 h-4 w-4"/> Nouveau recrutement
                        </Button>
                    </div>
                )}
            </div>

            <RecruitmentDialog
                open={isDialogOpen}
                onOpenChange={setIsDialogOpen}
                recruitment={editingRecruitment}
                onSave={handleSave}
                confirm={confirm}
            />
        </div>
    );
}
