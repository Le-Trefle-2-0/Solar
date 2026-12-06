import Link from "next/link";
import {redirect} from "next/navigation";
import {format} from "date-fns";
import {fr} from "date-fns/locale";
import {ChevronRight, Image as ImageIcon, ScrollText} from "lucide-react";
import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {constructMetadata} from "@/lib/metadata";
import {Page} from "@/components/ui";
import {cn} from "@/lib/utils";

export const metadata = constructMetadata({title: "Problèmes signalés", noIndex: true});

const FILTERS = [
    {id: "open", label: "À traiter"},
    {id: "resolved", label: "Traités"},
    {id: "all", label: "Tous"},
] as const;

const PAGE_SIZE = 50;

/** Administration › Système: the problems members reported from their settings, newest first */
export default async function BugReportsPage({searchParams}: {searchParams: Promise<{status?: string; page?: string}>}) {
    const access = await getAccess();
    if (!access) redirect("/auth/sign-in");
    if (!can(access.permissions, "system.debug")) redirect("/app");

    const params = await searchParams;
    const status = FILTERS.some(f => f.id === params.status) ? params.status as typeof FILTERS[number]["id"] : "open";
    const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
    const where = status === "open" ? {resolvedAt: null} : status === "resolved" ? {resolvedAt: {not: null}} : {};

    const [reports, total, open] = await Promise.all([
        prisma.bugReport.findMany({
            where,
            orderBy: {createdAt: "desc"},
            skip: (page - 1) * PAGE_SIZE,
            take: PAGE_SIZE,
            select: {id: true, userId: true, description: true, page: true, screenshots: true, clientLogs: true, resolvedAt: true, createdAt: true},
        }),
        prisma.bugReport.count({where}),
        prisma.bugReport.count({where: {resolvedAt: null}}),
    ]);
    const users = await prisma.user.findMany({
        where: {id: {in: [...new Set(reports.flatMap(r => r.userId ? [r.userId] : []))]}},
        select: {id: true, name: true, username: true},
    });
    const nameOf = new Map(users.map(u => [u.id, u.username || u.name]));
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const link = (s: string, p = 1) => `/app/admin/bugs?status=${s}${p > 1 ? `&page=${p}` : ""}`;

    return (
        <Page title="Problèmes signalés"
              description="Ce que les membres ont signalé depuis leurs paramètres (Signaler un problème), avec leurs captures d'écran et les journaux de leur navigateur.">
            <div className="space-y-4 p-6 pl-14 pt-2 md:pl-6">
                <nav aria-label="Filtrer les signalements" className="flex flex-wrap gap-2">
                    {FILTERS.map(f => (
                        <Link key={f.id} href={link(f.id)} aria-current={f.id === status ? "page" : undefined}
                              className={cn("rounded-full border px-3 py-1 text-sm transition-colors",
                                  f.id === status ? "border-primary bg-primary/10 font-medium text-primary" : "hover:bg-muted")}>
                            {f.label}{f.id === "open" && open > 0 ? ` (${open})` : ""}
                        </Link>
                    ))}
                </nav>

                {reports.length === 0 ? (
                    <p className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
                        {status === "open" ? "Aucun problème à traiter." : "Aucun signalement."}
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
                                        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                                            r.resolvedAt ? "bg-muted text-muted-foreground" : "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100")}>
                                            {r.resolvedAt ? "Traité" : "À traiter"}
                                        </span>
                                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden/>
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                )}

                {pages > 1 && (
                    <nav aria-label="Pages" className="flex items-center justify-between text-sm">
                        {page > 1 ? <Link href={link(status, page - 1)} className="underline underline-offset-2">Précédents</Link> : <span/>}
                        <span className="text-muted-foreground">Page {page} sur {pages}</span>
                        {page < pages ? <Link href={link(status, page + 1)} className="underline underline-offset-2">Suivants</Link> : <span/>}
                    </nav>
                )}
            </div>
        </Page>
    );
}
