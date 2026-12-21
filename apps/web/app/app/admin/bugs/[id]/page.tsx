import {notFound, redirect} from "next/navigation";
import {format} from "date-fns";
import {fr} from "date-fns/locale";
import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {constructMetadata} from "@/lib/metadata";
import {Page} from "@/components/ui";
import {CONTEXT_LABELS} from "@/lib/bug-reports";
import type {ClientLogEntry} from "@/lib/client-log";
import {BugReportLogs, BugReportTriage} from "@/components/admin/bugs/bug-report-detail";
import {BugReportGithub} from "@/components/admin/bugs/bug-report-github";
import {canWriteIssues, githubRepo} from "@/lib/github";

export const metadata = constructMetadata({title: "Problème signalé", noIndex: true});

const when = (d: Date) => format(d, "EEEE d MMMM yyyy 'à' HH:mm", {locale: fr});

function parse<T>(text: string | null, fallback: T): T {
    if (!text) return fallback;
    try {
        return JSON.parse(text) as T;
    } catch {
        return fallback;
    }
}

/** One problem a member reported: what they wrote, their screenshots, their app's context and logs */
export default async function BugReportPage({params}: {params: Promise<{id: string}>}) {
    const access = await getAccess();
    if (!access) redirect("/auth/sign-in");
    if (!can(access.permissions, "system.debug")) redirect("/app");

    const {id} = await params;
    const report = await prisma.bugReport.findUnique({where: {id}});
    if (!report) notFound();

    const people = await prisma.user.findMany({
        where: {id: {in: [report.userId, report.resolvedById].filter((x): x is string => !!x)}},
        select: {id: true, name: true, username: true, email: true},
    });
    const reporter = people.find(p => p.id === report.userId);
    const resolver = people.find(p => p.id === report.resolvedById);
    const screenshots = Array.isArray(report.screenshots) ? report.screenshots.filter((s): s is string => typeof s === "string") : [];
    const context = parse<Record<string, string>>(report.context, {});
    const logs = parse<ClientLogEntry[] | null>(report.clientLogs, null);
    const contextRows = [
        ...Object.keys(CONTEXT_LABELS).filter(k => context[k]).map(k => [CONTEXT_LABELS[k], context[k]] as const),
        ...Object.keys(context).filter(k => !(k in CONTEXT_LABELS)).map(k => [k, context[k]] as const),
    ];

    return (
        <Page title="Problème signalé" back={{href: "/app/admin/bugs", label: "Problèmes signalés"}}
              description={`Le ${when(report.createdAt)}, par ${reporter ? `${reporter.username || reporter.name} (${reporter.email})` : "un compte supprimé depuis"}.`}>
            <div className="max-w-4xl space-y-8 p-6 pl-14 pt-2 md:pl-6">
                <BugReportTriage id={report.id} status={report.status} kind={report.kind} urgency={report.urgency}
                                 resolvedLabel={report.status === "RESOLVED" && report.resolvedAt ? `Résolu le ${when(report.resolvedAt)}${resolver ? ` par ${resolver.username || resolver.name}` : ""}.` : null}/>
                {(!report.kind || !report.urgency) && (
                    <p className="text-sm text-muted-foreground">
                        Envoyé avant que le formulaire ne demande le type et l&apos;urgence : précisez-les ci-dessus pour le classer.
                    </p>
                )}

                <BugReportGithub id={report.id} canWrite={canWriteIssues()} issue={report.githubIssue ? {
                    number: report.githubIssue,
                    title: report.githubTitle,
                    state: report.githubState,
                    milestone: report.githubMilestone,
                    url: `https://github.com/${githubRepo()}/issues/${report.githubIssue}`,
                    fixedIn: report.fixedIn,
                    checkedAt: report.githubCheckedAt?.toISOString() ?? null,
                } : null}/>

                <section aria-labelledby="bug-description" className="space-y-2">
                    <h2 id="bug-description" className="text-sm font-semibold">Description</h2>
                    <p className="whitespace-pre-wrap rounded-md border bg-muted/30 p-4 text-sm">{report.description}</p>
                </section>

                <section aria-labelledby="bug-context" className="space-y-2">
                    <h2 id="bug-context" className="text-sm font-semibold">Contexte</h2>
                    <dl className="divide-y rounded-md border text-sm">
                        <div className="flex flex-col gap-0.5 px-3 py-2 sm:flex-row sm:gap-4">
                            <dt className="shrink-0 text-muted-foreground sm:w-48">Page</dt>
                            <dd className="break-all font-mono text-xs leading-5">{report.page ?? "inconnue"}</dd>
                        </div>
                        {contextRows.map(([label, value]) => (
                            <div key={label} className="flex flex-col gap-0.5 px-3 py-2 sm:flex-row sm:gap-4">
                                <dt className="shrink-0 text-muted-foreground sm:w-48">{label}</dt>
                                <dd className="break-all text-xs leading-5">{value}</dd>
                            </div>
                        ))}
                    </dl>
                </section>

                <section aria-labelledby="bug-screens" className="space-y-2">
                    <h2 id="bug-screens" className="text-sm font-semibold">Captures d&apos;écran</h2>
                    {screenshots.length === 0 ? (
                        <p className="text-sm text-muted-foreground">Aucune.</p>
                    ) : (
                        <div className="grid gap-4 sm:grid-cols-2">
                            {screenshots.map((s, i) => (
                                <a key={s} href={`/api/files/${s}`} target="_blank" rel="noreferrer"
                                   className="block overflow-hidden rounded-md border transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                    {/* eslint-disable-next-line @next/next/no-img-element -- a stored file, served with its own access check */}
                                    <img src={`/api/files/${s}`} alt={`Capture d'écran ${i + 1}`} className="max-h-96 w-full bg-muted object-contain"/>
                                </a>
                            ))}
                        </div>
                    )}
                </section>

                <section aria-labelledby="bug-logs" className="space-y-2">
                    <h2 id="bug-logs" className="text-sm font-semibold">Journaux du navigateur</h2>
                    {logs ? <BugReportLogs id={report.id} logs={logs}/> : (
                        <p className="text-sm text-muted-foreground">Le membre n&apos;a pas joint ses journaux.</p>
                    )}
                </section>
            </div>
        </Page>
    );
}
