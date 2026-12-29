"use client";

import {useMemo, useState} from "react";
import {usePointerReorder} from "@/hooks/use-pointer-reorder";
import {useConfirm} from "@/components/ui/confirm-dialog";
import type {Recruitment} from "../../../../generated/prisma";
import {Button} from "@/components/ui/button";
import * as Icons from "lucide-react";
import {BellRing, Edit, GripVertical, Inbox, Plus, Trash2, Users} from "lucide-react";
import Link from "next/link";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {RecruitmentDialog} from "./recruitment-dialog";
import {deleteRecruitment, getWaitingCount, reorderRecruitments, toggleRecruitment} from "@/app/actions/recruitments";
import {applicationsLabel, compareRecruitments, type MessageTemplates, openingWarning, type RecruitmentStage, waitingLabel} from "@/lib/recruitments";
import type {ReviewerCandidate} from "./reviewer-picker";
import {toast} from "sonner";
import {Badge} from "@/components/ui/badge";
import {Switch} from "@/components/ui/switch";
import {cn} from "@/lib/utils";

/** A recruitment with how many people wait for it to open (#327), its steps and applications. */
export type RecruitmentRow = Omit<Recruitment, "stages" | "messageTemplates"> & {
    stages: RecruitmentStage[];
    messageTemplates: MessageTemplates;
    interviewers: {userId: string; required: boolean}[];
    waitingCount: number;
    applicationCount: number;
};

interface RecruitmentClientProps {
    initialData: RecruitmentRow[];
    reviewerCandidates: ReviewerCandidate[];
    categories: {id: string; name: string; memberIds: string[]}[];
    /** Roles a retained person can be invited with */
    roles: string[];
    /** Applications kept in Solar (lib/recruitmentWorkflow.ts) */
    solar: boolean;
}

export function RecruitmentClient({initialData, reviewerCandidates, categories, roles, solar}: RecruitmentClientProps) {
    const [confirm, confirmDialog] = useConfirm();
    const [recruitments, setRecruitments] = useState<RecruitmentRow[]>(initialData);
    const [isDialogOpen, setIsDialogOpen] = useState(false);
    const [editingRecruitment, setEditingRecruitment] = useState<RecruitmentRow | null>(null);

    // Open ones first, then closed ones, each in the chosen order
    const sorted = useMemo(() => [...recruitments].sort(compareRecruitments), [recruitments]);

    const saveOrder = async (list: RecruitmentRow[]) => {
        try {
            await reorderRecruitments(list.map(r => r.id));
        } catch {
            toast.error("Ordre non enregistré");
        }
    };

    /** Moves a recruitment to another's place, within its group only (open or closed). */
    const moveTo = (fromId: string, toId: string) => {
        const from = sorted.findIndex(r => r.id === fromId);
        const to = sorted.findIndex(r => r.id === toId);
        if (from < 0 || to < 0 || from === to || sorted[from].enabled !== sorted[to].enabled) return null;
        const list = [...sorted];
        const [item] = list.splice(from, 1);
        list.splice(to, 0, item);
        const placed = list.map((r, order) => ({...r, order}));
        setRecruitments(placed);
        return placed;
    };

    // Dragged by the handle (mouse, pen or finger): the card under it takes the dragged one's place
    const reorder = usePointerReorder({
        onOver: (from, to) => moveTo(from, to) ? from : null,
        onEnd: moved => { if (moved) saveOrder(sorted); },
    });
    const dragged = reorder.dragged;

    /** Keyboard alternative to dragging (Alt + ↑ / ↓ on the handle): one place before or after. */
    const step = (id: string, delta: -1 | 1) => {
        const target = sorted[sorted.findIndex(r => r.id === id) + delta];
        const list = target && moveTo(id, target.id);
        if (list) saveOrder(list);
    };

    const handleAdd = () => {
        setEditingRecruitment(null);
        setIsDialogOpen(true);
    };

    const handleEdit = (recruitment: RecruitmentRow) => {
        setEditingRecruitment(recruitment);
        setIsDialogOpen(true);
    };

    const handleDelete = async (id: string) => {
        const count = recruitments.find(r => r.id === id)?.applicationCount ?? 0;
        if (!await confirm({
            title: "Supprimer ce recrutement ?",
            description: count > 0
                ? `Ses ${applicationsLabel(count).toLowerCase()} sont effacées avec lui, notes comprises. Pour ne plus en recevoir, fermez-le plutôt.`
                : undefined,
            action: "Supprimer",
            destructive: true,
        })) return;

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
            <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">
                    {recruitments.length > 1 && <>
                        Glissez les recrutements par leur poignée pour choisir leur ordre sur la page Devenir bénévole (au clavier : Alt + ↑ / ↓).
                        Les recrutements fermés s&apos;affichent toujours après ceux qui sont ouverts.
                    </>}
                </p>
                <Button onClick={handleAdd}>
                    <Plus className="mr-2 h-4 w-4"/> Publier un recrutement
                </Button>
            </div>

            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {sorted.map((recruitment) => {
                    const Icon = (Icons as any)[recruitment.icon || "Users"] || Icons.Users;
                    return (
                        <Card key={recruitment.id} {...reorder.item(recruitment.id)}
                              className={cn("flex flex-col p-4 transition",
                                  dragged === recruitment.id && "border-dashed border-primary opacity-40")}>
                            <CardHeader className="p-0">
                                <div className="flex items-center justify-between">
                                    <div className="flex min-w-0 items-center gap-2">
                                        <button type="button"
                                                className="-ml-1 shrink-0 cursor-grab touch-none select-none rounded p-1 text-muted-foreground hover:bg-muted active:cursor-grabbing"
                                                aria-label={`Déplacer « ${recruitment.title} » (Alt + flèche haut ou bas)`}
                                                {...reorder.handle(recruitment.id)}
                                                onKeyDown={e => {
                                                    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                                                    e.preventDefault();
                                                    step(recruitment.id, e.key === "ArrowUp" ? -1 : 1);
                                                }}>
                                            <GripVertical className="h-4 w-4"/>
                                        </button>
                                        <div className="shrink-0 p-2 bg-primary/10 rounded-lg text-primary">
                                            <Icon className="h-5 w-5"/>
                                        </div>
                                        <div className="ml-1 flex min-w-0 flex-col">
                                            <CardTitle
                                                className="line-clamp-1 text-base font-semibold">{recruitment.title}</CardTitle>
                                            <div className="mt-1">
                                                {recruitment.enabled ? (
                                                    <Badge variant="default"
                                                           className="bg-primary/20 text-primary border-primary/20 hover:bg-primary/30 text-[10px] py-0 h-4">Actif</Badge>
                                                ) : (
                                                    <Badge variant="destructive"
                                                           className="bg-destructive/20 text-red-800 border-destructive/20 dark:bg-destructive/25 dark:text-red-200 hover:bg-destructive/30 text-[10px] py-0 h-4">Inactif</Badge>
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
                                    Créé le {new Date(recruitment.createdAt).toLocaleDateString("fr-FR", {timeZone: "Europe/Paris"})}
                                </div>
                                {solar && (
                                    <Link href={`/app/recruitments/candidatures?recrutement=${recruitment.id}`}
                                          className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
                                        <Inbox aria-hidden className="h-4 w-4"/>
                                        {applicationsLabel(recruitment.applicationCount)}
                                    </Link>
                                )}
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
                reviewerCandidates={reviewerCandidates}
                categories={categories}
                roles={roles}
                solar={solar}
            />
        </div>
    );
}
