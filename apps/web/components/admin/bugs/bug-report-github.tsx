"use client";

import {useState, useTransition} from "react";
import {useRouter} from "next/navigation";
import {ExternalLink, CircleDot, Link2, Link2Off, Loader2, ShieldAlert} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Textarea} from "@/components/ui/textarea";
import {Checkbox} from "@/components/ui/checkbox";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {createBugIssue, linkBugIssue, listIssueMilestones, unlinkBugIssue} from "@/app/actions/bug-reports";
import {ISSUE_TITLE_MAX} from "@/lib/github";

const NO_MILESTONE = "none";

/** The issue's text to start from: a frame, never what the member wrote (the repository is public) */
const BODY_TEMPLATE = "## Problème\n\n\n## Pour le reproduire\n\n1. \n\n## Attendu\n\n";

export interface LinkedIssue {
    number: number;
    title: string | null;
    state: string | null;
    milestone: string | null;
    url: string;
    fixedIn: string | null;
    checkedAt: string | null;
}

/**
 * The report on GitHub: « Créer une issue » from a draft the developer writes, or « Lier » to an
 * issue that exists (the same problem reported again). Linked, the report follows the issue: Solar
 * reads it every few minutes, and the member sees where it is.
 */
export function BugReportGithub({id, issue, canWrite}: {id: string; issue: LinkedIssue | null; canWrite: boolean}) {
    const router = useRouter();
    const [confirm, confirmDialog] = useConfirm();
    const [pending, start] = useTransition();
    const [creating, setCreating] = useState(false);
    const [linking, setLinking] = useState(false);
    const [title, setTitle] = useState("");
    const [body, setBody] = useState(BODY_TEMPLATE);
    const [roadmap, setRoadmap] = useState(false);
    const [milestone, setMilestone] = useState(NO_MILESTONE);
    const [milestones, setMilestones] = useState<Array<{number: number; title: string}> | null>(null);
    const [ref, setRef] = useState("");

    const openCreate = () => {
        setCreating(true);
        if (milestones) return;
        start(async () => {
            const result = await listIssueMilestones();
            if ("error" in result) {
                toast.error(result.error);
                setMilestones([]);
            } else setMilestones(result.milestones);
        });
    };

    const create = () => start(async () => {
        const result = await createBugIssue(id, {
            title, body, roadmap, milestone: milestone === NO_MILESTONE ? null : Number(milestone),
        });
        if ("error" in result) {
            toast.error(result.error);
            return;
        }
        toast.success(`Issue #${result.number} créée`, {action: {label: "Ouvrir", onClick: () => window.open(result.url, "_blank", "noopener")}});
        setCreating(false);
        router.refresh();
    });

    const link = () => start(async () => {
        const result = await linkBugIssue(id, ref);
        if ("error" in result) {
            toast.error(result.error);
            return;
        }
        toast.success(`Lié à l'issue #${result.number}`);
        setLinking(false);
        setRef("");
        router.refresh();
    });

    const unlink = async () => {
        if (!issue) return;
        const ok = await confirm({
            title: `Délier l'issue #${issue.number} ?`,
            description: "Le signalement ne suivra plus cette issue, qui reste sur GitHub. Son statut ne change pas.",
            action: "Délier",
        });
        if (!ok) return;
        start(async () => {
            const result = await unlinkBugIssue(id);
            if ("error" in result) toast.error(result.error);
            else router.refresh();
        });
    };

    return (
        <section aria-labelledby="bug-github" className="space-y-2">
            <h2 id="bug-github" className="flex items-center gap-2 text-sm font-semibold">
                <CircleDot className="size-4" aria-hidden/> GitHub
                {pending && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="En cours"/>}
            </h2>
            {issue ? (
                <div className="flex flex-wrap items-center gap-3 rounded-md border p-3 text-sm">
                    <a href={issue.url} target="_blank" rel="noopener noreferrer"
                       className="inline-flex min-w-0 items-center gap-1.5 font-medium underline-offset-2 hover:underline">
                        <span className="text-muted-foreground">#{issue.number}</span>
                        <span className="truncate">{issue.title ?? "Issue"}</span>
                        <ExternalLink className="size-3.5 shrink-0" aria-hidden/>
                    </a>
                    <span className="text-muted-foreground">
                        {issue.state === "closed" ? (issue.fixedIn ? `Fermée · corrigé dans la ${issue.fixedIn}` : "Fermée") : "Ouverte"}
                        {issue.milestone && issue.state !== "closed" ? ` · ${issue.milestone}` : ""}
                        {!issue.checkedAt && " · le membre sera prévenu sous quelques minutes"}
                    </span>
                    <Button size="sm" variant="ghost" className="ml-auto" disabled={pending} onClick={unlink}>
                        <Link2Off className="mr-2 size-4" aria-hidden/> Délier
                    </Button>
                </div>
            ) : (
                <div className="flex flex-wrap items-center gap-2 rounded-md border p-3">
                    <p className="mr-auto text-sm text-muted-foreground">
                        {canWrite ? "Validé ? Ouvrez une issue : le membre suivra son avancement dans ses paramètres."
                            : "Pour créer une issue d'ici, configurez GITHUB_ISSUES_TOKEN sur le serveur. Vous pouvez déjà lier une issue existante."}
                    </p>
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => setLinking(true)}>
                        <Link2 className="mr-2 size-4" aria-hidden/> Lier à une issue
                    </Button>
                    <Button size="sm" disabled={pending || !canWrite} onClick={openCreate}>
                        <CircleDot className="mr-2 size-4" aria-hidden/> Créer une issue
                    </Button>
                </div>
            )}

            <Dialog open={creating} onOpenChange={open => !pending && setCreating(open)}>
                <DialogContent className="sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>Créer une issue GitHub</DialogTitle>
                        <DialogDescription>
                            Écrivez-la avec vos mots : seul ce que vous écrivez ici part sur GitHub.
                        </DialogDescription>
                    </DialogHeader>
                    <p className="flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden/>
                        <span>
                            Le dépôt est public. N&apos;y mettez ni nom, ni pseudo, ni détail d&apos;une écoute ou
                            d&apos;une personne. Les captures, les journaux et le nom du membre restent dans Solar.
                        </span>
                    </p>
                    <div className="space-y-4">
                        <div className="space-y-1">
                            <Label htmlFor={`${id}-issue-title`}>Titre</Label>
                            <Input id={`${id}-issue-title`} value={title} maxLength={ISSUE_TITLE_MAX} autoFocus
                                   placeholder="Le bouton « Envoyer » ne répond pas sur mobile"
                                   onChange={e => setTitle(e.target.value)}/>
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor={`${id}-issue-body`}>Description</Label>
                            <Textarea id={`${id}-issue-body`} value={body} rows={10} className="font-mono text-xs"
                                      onChange={e => setBody(e.target.value)}/>
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-1">
                                <Label htmlFor={`${id}-issue-milestone`}>Jalon</Label>
                                <Select value={milestone} onValueChange={setMilestone} disabled={!milestones}>
                                    <SelectTrigger id={`${id}-issue-milestone`} className="w-full">
                                        <SelectValue placeholder="Chargement…"/>
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value={NO_MILESTONE}>Aucun pour l&apos;instant</SelectItem>
                                        {milestones?.map(m => <SelectItem key={m.number} value={String(m.number)}>{m.title}</SelectItem>)}
                                    </SelectContent>
                                </Select>
                            </div>
                            <label className="flex items-start gap-2 self-end pb-2 text-sm">
                                <Checkbox checked={roadmap} onCheckedChange={v => setRoadmap(v === true)} className="mt-0.5"/>
                                <span>Montrer dans la feuille de route des bénévoles</span>
                            </label>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" disabled={pending} onClick={() => setCreating(false)}>Annuler</Button>
                        <Button disabled={pending || title.trim().length < 5} onClick={create}>
                            {pending && <Loader2 className="mr-2 size-4 animate-spin" aria-hidden/>}
                            Créer l&apos;issue
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={linking} onOpenChange={open => !pending && setLinking(open)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Lier à une issue existante</DialogTitle>
                        <DialogDescription>
                            Le même problème a déjà une issue : ce signalement la suivra aussi.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-1">
                        <Label htmlFor={`${id}-issue-ref`}>Numéro ou adresse de l&apos;issue</Label>
                        <Input id={`${id}-issue-ref`} value={ref} placeholder="#341" autoFocus
                               onChange={e => setRef(e.target.value)}
                               onKeyDown={e => e.key === "Enter" && ref.trim() && link()}/>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" disabled={pending} onClick={() => setLinking(false)}>Annuler</Button>
                        <Button disabled={pending || !ref.trim()} onClick={link}>Lier</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            {confirmDialog}
        </section>
    );
}
