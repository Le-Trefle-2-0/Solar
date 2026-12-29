import Link from "next/link";
import {notFound, redirect} from "next/navigation";
import {format} from "date-fns";
import {fr} from "date-fns/locale";
import {AlertTriangle, ChevronRight, Image as ImageIcon, ScrollText} from "lucide-react";
import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {constructMetadata} from "@/lib/metadata";
import {Page} from "@/components/ui";
import {cn} from "@/lib/utils";
import {
    BUG_KINDS, BUG_STATUSES, BUG_URGENCIES, type BugReportFilters, bugReportOrder, bugReportsHref, bugReportWhere,
    KIND_OPTIONS, OPEN_STATUSES, parseBugReportFilters, STATUS_LABELS, URGENCY_OPTIONS,
} from "@/lib/bug-reports";
import {KindBadge, StatusBadge, UrgencyBadge} from "@/components/admin/bugs/bug-report-badges";

export const metadata = constructMetadata({title: "Problèmes signalés", noIndex: true});

/** The filter rows: each one keeps the others as they are */
const ROWS: {key: keyof BugReportFilters; label: string; options: {id: string; label: string}[]}[] = [
    {
        key: "status", label: "Statut", options: [
            {id: "open", label: "À traiter"},
            ...BUG_STATUSES.map(s => ({id: s, label: STATUS_LABELS[s]})),
            {id: "all", label: "Tous"},
        ],
    },
    {
        key: "urgency", label: "Urgence", options: [
            {id: "all", label: "Toutes"},
            ...BUG_URGENCIES.map(u => ({id: u, label: URGENCY_OPTIONS[u].short})),
            {id: "none", label: "Non précisée"},
        ],
    },
    {
        key: "kind", label: "Type", options: [
            {id: "all", label: "Tous"},
            ...BUG_KINDS.map(k => ({id: k, label: KIND_OPTIONS[k].short})),
            {id: "none", label: "Non précisé"},
        ],
    },
    {
        key: "sort", label: "Ordre", options: [
            {id: "priority", label: "Priorité"},
            {id: "recent", label: "Plus récents"},
        ],
    },
];

const PAGE_SIZE = 50;

/**
 * Administration › Système: what members reported from their settings. Those still to deal with,
 * by priority (urgent and blocking first), filtered by status, urgency and type.
 */
export default async function BugReportsPage({searchParams}: {searchParams: Promise<Record<string, string | string[] | undefined>>}) {
    const access = await getAccess();
    if (!access) redirect("/auth/sign-in");
    if (!can(access.permissions, "system.debug")) notFound();

    const params = await searchParams;
    const filters = parseBugReportFilters(params);
    const page = Math.max(1, Number.parseInt(String(params.page ?? "1"), 10) || 1);
    const where = bugReportWhere(filters);

    const [reports, total, open, urgent] = await Promise.all([
        prisma.bugReport.findMany({
            where,
            orderBy: bugReportOrder(filters),
            skip: (page - 1) * PAGE_SIZE,
            take: PAGE_SIZE,
            select: {
                id: true, userId: true, description: true, page: true, screenshots: true, clientLogs: true,
                kind: true, urgency: true, status: true, createdAt: true, githubIssue: true,
            },
        }),
        prisma.bugReport.count({where}),
        prisma.bugReport.count({where: {status: {in: [...OPEN_STATUSES]}}}),
        prisma.bugReport.count({where: {status: {in: [...OPEN_STATUSES]}, urgency: "HIGH"}}),
    ]);
    const users = await prisma.user.findMany({
        where: {id: {in: [...new Set(reports.flatMap(r => r.userId ? [r.userId] : []))]}},
        select: {id: true, name: true, username: true},
    });
    const nameOf = new Map(users.map(u => [u.id, u.username || u.name]));
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const link = (change: Partial<BugReportFilters>, p = 1) => bugReportsHref({...filters, ...change}, p);

    return (
        <Page title="Problèmes signalés"
              description="Ce que les membres ont signalé depuis leurs paramètres (Signaler un problème), avec leurs captures d'écran et les journaux de leur navigateur. Par défaut : ceux à traiter, les urgents et bloquants en premier.">
            <div className="space-y-4 p-6 pl-14 pt-2 md:pl-6">
                {urgent > 0 && (
                    <Link href={link({status: "open", urgency: "HIGH", kind: "all"})}
                          className="flex items-center gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900 transition-colors hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100">
                        <AlertTriangle className="size-4 shrink-0" aria-hidden/>
                        {urgent} signalement{urgent > 1 ? "s" : ""} urgent{urgent > 1 ? "s" : ""} à traiter (écoutes en cours gênées)
                    </Link>
                )}

                <div className="space-y-2">
                    {ROWS.map(row => (
                        <nav key={row.key} aria-label={`Filtrer par ${row.label.toLowerCase()}`} className="flex flex-wrap items-center gap-2">
                            <span className="w-16 shrink-0 text-xs text-muted-foreground">{row.label}</span>
                            {row.options.map(o => {
                                const current = filters[row.key] === o.id;
                                return (
                                    <Link key={o.id} href={link({[row.key]: o.id} as Partial<BugReportFilters>)} aria-current={current ? "page" : undefined}
                                          className={cn("rounded-full border px-3 py-1 text-sm transition-colors",
                                              current ? "border-primary bg-primary/10 font-medium text-primary" : "hover:bg-muted")}>
                                        {o.label}{row.key === "status" && o.id === "open" && open > 0 ? ` (${open})` : ""}
                                    </Link>
                                );
                            })}
                        </nav>
                    ))}
                </div>

                {reports.length === 0 ? (
                    <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
                        {filters.status === "open" && filters.kind === "all" && filters.urgency === "all" ? "Aucun problème à traiter." : "Aucun signalement pour ces filtres."}
                    </p>
                ) : (
                    <ul className="divide-y rounded-md border">
                        {reports.map(r => {
                            const shots = Array.isArray(r.screenshots) ? r.screenshots.length : 0;
                            return (
                                <li key={r.id}>
                                    <Link href={`/app/admin/bugs/${r.id}`}
                                          className="flex items-center gap-4 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none">
                                        <div className="min-w-0 flex-1 space-y-1">
                                            <p className="flex flex-wrap items-center gap-1.5">
                                                <UrgencyBadge urgency={r.urgency}/>
                                                <KindBadge kind={r.kind}/>
                                            </p>
                                            <p className="line-clamp-2 text-sm">{r.description}</p>
                                            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                                <span>{format(r.createdAt, "d MMM yyyy 'à' HH:mm", {locale: fr})}</span>
                                                <span>{r.userId ? nameOf.get(r.userId) ?? "Compte supprimé" : "Compte supprimé"}</span>
                                                {r.page && <span className="font-mono">{r.page}</span>}
                                                {shots > 0 && (
                                                    <span className="flex items-center gap-1">
                                                        <ImageIcon className="size-3.5" aria-hidden/>{shots} capture{shots > 1 ? "s" : ""}
                                                    </span>
                                                )}
                                                {r.clientLogs && (
                                                    <span className="flex items-center gap-1"><ScrollText className="size-3.5" aria-hidden/>journaux</span>
                                                )}
                                            </p>
                                        </div>
                                        {r.githubIssue && <span className="shrink-0 text-xs text-muted-foreground">#{r.githubIssue}</span>}
                                        <StatusBadge status={r.status}/>
                                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden/>
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                )}

                {pages > 1 && (
                    <nav aria-label="Pages" className="flex items-center justify-between text-sm">
                        {page > 1 ? <Link href={link({}, page - 1)} className="underline underline-offset-2">Précédents</Link> : <span/>}
                        <span className="text-muted-foreground">Page {page} sur {pages}</span>
                        {page < pages ? <Link href={link({}, page + 1)} className="underline underline-offset-2">Suivants</Link> : <span/>}
                    </nav>
                )}
            </div>
        </Page>
    );
}
