import Link from "next/link";
import {redirect} from "next/navigation";
import {format} from "date-fns";
import {fr} from "date-fns/locale";
import {CheckCircle2, Circle, ExternalLink, Sparkles, Wrench} from "lucide-react";
import prisma from "@/lib/prisma";
import {getAccess} from "@/lib/userPermissions";
import {constructMetadata} from "@/lib/metadata";
import {Page} from "@/components/ui";
import {loadRoadmap, type RoadmapItem, type RoadmapVersion} from "@/lib/roadmap";
import {currentVersion} from "@/lib/versions";
import {githubRepo} from "@/lib/github";
import {buildTimeline, loadProjectTasks, type ProjectTask, projectNumber, projectOwner, projectVersions} from "@/lib/project-roadmap";
import {RoadmapTimeline, StatusLegend} from "@/components/roadmap/roadmap-timeline";
import {cn} from "@/lib/utils";

export const metadata = constructMetadata({title: "Feuille de route", noIndex: true});

const KIND: Record<RoadmapItem["kind"], {label: string; icon: typeof Wrench} | null> = {
    fix: {label: "Correction", icon: Wrench},
    feature: {label: "Nouveauté", icon: Sparkles},
    other: null,
};

function Item({item, mine}: {item: RoadmapItem; mine: boolean}) {
    const kind = KIND[item.kind];
    return (
        <li className="flex items-start gap-3 px-3 py-2.5">
            {item.done
                ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="Fait"/>
                : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="À faire"/>}
            <div className="min-w-0 flex-1 space-y-1">
                <a href={item.url} target="_blank" rel="noopener noreferrer"
                   className={cn("text-sm underline-offset-2 hover:underline", item.done && "text-muted-foreground")}>
                    {item.title}
                </a>
                <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {kind && <span className="inline-flex items-center gap-1"><kind.icon className="size-3" aria-hidden/>{kind.label}</span>}
                    {mine ? <span className="font-medium text-primary">Votre signalement</span>
                        : item.reported && <span>Signalé par un·e bénévole</span>}
                </p>
            </div>
        </li>
    );
}

function Version({version, mine, current}: {version: RoadmapVersion; mine: Set<number>; current: string | null}) {
    const total = version.open + version.closed;
    const percent = total ? Math.round(version.closed / total * 100) : 0;
    const name = version.version ? `Solar ${version.version}` : version.title;
    return (
        <section aria-labelledby={`version-${version.number}`} className="space-y-3 rounded-lg border p-4">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 id={`version-${version.number}`} className="text-lg font-semibold">{name}</h2>
                {version.version && current === version.version && (
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">Version actuelle</span>
                )}
                {version.dueOn && (
                    <span className="text-sm text-muted-foreground">
                        Prévue pour le {format(new Date(version.dueOn), "d MMMM yyyy", {locale: fr})}
                    </span>
                )}
            </div>
            {version.description && <p className="whitespace-pre-line text-sm text-muted-foreground">{version.description}</p>}
            <div className="space-y-1">
                <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={percent}
                     aria-valuemin={0} aria-valuemax={100} aria-label={`Avancement de ${name}`}>
                    <div className="h-full rounded-full bg-primary transition-[width]" style={{width: `${percent}%`}}/>
                </div>
                <p className="text-xs text-muted-foreground">
                    {total === 0 ? "Rien de prévu pour l'instant."
                        : `${version.closed} tâche${version.closed > 1 ? "s" : ""} terminée${version.closed > 1 ? "s" : ""} sur ${total} (${percent} %)`}
                </p>
            </div>
            {version.items.length > 0 && (
                <ul className="divide-y rounded-md border">
                    {version.items.map(i => <Item key={i.number} item={i} mine={mine.has(i.number)}/>)}
                </ul>
            )}
        </section>
    );
}

/** The timeline of one version (GitHub project), or null when the project cannot be read */
async function projectTimeline(requested: string | undefined, current: string | null, today: string) {
    let tasks: ProjectTask[] | null;
    try {
        tasks = await loadProjectTasks();
    } catch (e) {
        console.warn("[roadmap] project:", e instanceof Error ? e.message : e);
        return null;
    }
    if (!tasks) return null;
    const versions = projectVersions(tasks, current);
    const version = versions.find(v => v.version === requested)?.version ?? versions[0]?.version ?? null;
    return {versions, timeline: version ? buildTimeline(tasks, version, today) : null};
}

/** The member's own reports among these issues */
async function mineOf(userId: string, numbers: number[]) {
    if (numbers.length === 0) return new Set<number>();
    return new Set((await prisma.bugReport.findMany({
        where: {userId, githubIssue: {in: numbers}},
        select: {githubIssue: true},
    })).map(r => r.githubIssue!));
}

/**
 * Feuille de route: the versions of Solar in preparation, for every member. With access to the
 * GitHub project, one version at a time as a timeline (features, their tasks and dates), as the
 * project's own views show it; otherwise the milestones and what the developers marked for them.
 */
export default async function RoadmapPage({searchParams}: {searchParams: Promise<{version?: string}>}) {
    const access = await getAccess();
    if (!access) redirect("/auth/sign-in");

    const current = currentVersion();
    const today = new Date().toLocaleDateString("sv-SE", {timeZone: "Europe/Paris"});
    const {version: requested} = await searchParams;
    const project = await projectTimeline(requested, current, today);

    let versions: RoadmapVersion[] | null = null;
    if (!project) {
        try {
            versions = await loadRoadmap(current);
        } catch (e) {
            console.warn("[roadmap]", e instanceof Error ? e.message : e);
        }
    }
    const timeline = project?.timeline ?? null;
    const mine = await mineOf(access.userId, timeline
        ? timeline.groups.flatMap(g => g.tasks.map(t => t.number))
        : versions?.flatMap(v => v.items.filter(i => i.reported).map(i => i.number)) ?? []);
    const percent = timeline && timeline.total ? Math.round(timeline.done / timeline.total * 100) : 0;

    return (
        <Page title="Feuille de route"
              description="Ce que prépare l'équipe technique pour les prochaines versions de Solar, et où elle en est.">
            <div className={cn("space-y-6 p-6 pl-14 pt-2 md:pl-6", !project && "max-w-3xl")}>
                <p className="text-sm text-muted-foreground">
                    {current && <>Vous utilisez Solar {current}. </>}
                    <Link href="/app/nouveautes" className="underline underline-offset-2">Voir les nouveautés des dernières versions</Link>
                    {" · "}
                    <Link href="/app/settings?section=bug" className="underline underline-offset-2">Signaler un problème ou proposer une idée</Link>
                </p>

                {project ? (
                    project.versions.length === 0 || !timeline ? (
                        <p className="rounded-md border p-4 text-sm text-muted-foreground">Aucune version en préparation pour l&apos;instant.</p>
                    ) : (
                        <>
                            <nav aria-label="Versions" className="flex flex-wrap gap-2">
                                {project.versions.map(v => (
                                    <Link key={v.version} href={`/app/feuille-de-route?version=${v.version}`} scroll={false}
                                          aria-current={v.version === timeline.version ? "page" : undefined}
                                          className={cn("rounded-full border px-3 py-1 text-sm transition-colors hover:bg-muted",
                                              v.version === timeline.version && "border-primary bg-primary/10 font-medium text-primary")}>
                                        Solar {v.version}{v.version === current ? " (actuelle)" : ""}
                                    </Link>
                                ))}
                            </nav>
                            <div className="flex flex-wrap items-end justify-between gap-4">
                                <div className="space-y-1">
                                    <h2 className="text-lg font-semibold">Solar {timeline.version}</h2>
                                    <p className="text-sm text-muted-foreground">
                                        {timeline.due && <>Prévue pour le {format(new Date(`${timeline.due}T12:00:00Z`), "d MMMM yyyy", {locale: fr})} · </>}
                                        {timeline.done} tâche{timeline.done > 1 ? "s" : ""} terminée{timeline.done > 1 ? "s" : ""} sur {timeline.total} ({percent} %)
                                    </p>
                                </div>
                                <StatusLegend/>
                            </div>
                            <RoadmapTimeline timeline={timeline} today={today} mine={mine}/>
                        </>
                    )
                ) : versions === null ? (
                    <p className="rounded-md border p-4 text-sm text-muted-foreground" role="status">
                        La feuille de route n&apos;a pas pu être chargée depuis GitHub. Réessayez dans quelques minutes.
                    </p>
                ) : versions.length === 0 ? (
                    <p className="rounded-md border p-4 text-sm text-muted-foreground">Aucune version en préparation pour l&apos;instant.</p>
                ) : versions.map(v => <Version key={v.number} version={v} mine={mine} current={current}/>)}

                <p className="text-xs text-muted-foreground">
                    Mise à jour toutes les 10 minutes depuis{" "}
                    <a href={project ? `https://github.com/orgs/${projectOwner()}/projects/${projectNumber()}` : `https://github.com/${githubRepo()}/milestones`}
                       target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2">
                        GitHub <ExternalLink className="size-3" aria-hidden/>
                    </a>.
                </p>
            </div>
        </Page>
    );
}
