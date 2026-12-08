"use client";

import {useEffect, useState} from "react";
import {format, parseISO} from "date-fns";
import {fr} from "date-fns/locale";
import {ArrowDown, ArrowRight, ArrowUp, Clock, Eye, Footprints, LogIn, LogOut, MousePointerClick, Users} from "lucide-react";
import {Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis} from "recharts";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {Skeleton} from "@/components/ui/skeleton";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@/components/ui/tabs";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/ui/table";
import {ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent} from "@/components/ui/chart";
import {cn} from "@/lib/utils";
import {getAudienceReport, type AudiencePeriod} from "@/app/actions/audience";
import type {AudienceReport} from "@/lib/audience/report";
import {FlowChart} from "./flow-chart";
import {HistoryPanel} from "./history-panel";
import {DEVICE_LABELS, languageLabel, regionLabel, SOURCE_LABELS, type Source} from "@/lib/audience/classify";

const PERIODS: {value: AudiencePeriod; label: string}[] = [
    {value: 7, label: "7 derniers jours"},
    {value: 30, label: "30 derniers jours"},
    {value: 90, label: "3 derniers mois"},
    {value: 365, label: "12 derniers mois"},
];

const GREEN = "#8cc088";
const BLUE = "#5b8def";
const GREY = "#a1a1aa";
const chartConfig: ChartConfig = {
    visits: {label: "Visites", theme: {light: GREEN, dark: GREEN}},
    pageViews: {label: "Pages vues", theme: {light: BLUE, dark: BLUE}},
    imported: {label: "Visites (counter.dev)", theme: {light: GREY, dark: GREY}},
};

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
/** The two years before in lighter shades, this year in the site's green */
const YEAR_COLORS = ["#a1a1aa", BLUE, GREEN];

const number = (n: number) => n.toLocaleString("fr-FR");
const percent = (n: number) => `${Math.round(n * 100)} %`;

function duration(seconds: number | null): string {
    if (seconds === null) return "—";
    const s = Math.round(seconds);
    if (s < 60) return `${s} s`;
    const m = Math.floor(s / 60);
    return `${m} min ${String(s % 60).padStart(2, "0")} s`;
}

/** A page as shown: its path, the home page named */
const pageName = (path: string) => path === "/" ? "Accueil (/)" : path;

function Variation({now, before}: {now: number; before: number}) {
    if (!before) return null;
    const change = (now - before) / before;
    if (Math.abs(change) < 0.005) return <span className="text-xs text-muted-foreground">stable</span>;
    const up = change > 0;
    const Icon = up ? ArrowUp : ArrowDown;
    return (
        <span className={cn("inline-flex items-center gap-0.5 text-xs", up ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400")}>
            <Icon className="size-3" aria-hidden/>
            {up ? "+" : "−"}{Math.abs(Math.round(change * 100))} %
            <span className="sr-only"> par rapport à la période précédente</span>
        </span>
    );
}

function Figure({icon: Icon, label, value, hint, children}: {icon: typeof Users; label: string; value: string; hint?: string; children?: React.ReactNode}) {
    return (
        <Card className="gap-2 py-4">
            <CardHeader className="px-4">
                <CardDescription className="flex items-center gap-1.5"><Icon className="size-4" aria-hidden/> {label}</CardDescription>
            </CardHeader>
            <CardContent className="px-4">
                <div className="text-2xl font-semibold tabular-nums">{value}</div>
                <div className="flex min-h-4 items-center gap-2 text-xs text-muted-foreground">{children}{hint}</div>
            </CardContent>
        </Card>
    );
}

/** A ranking with its bars, the figures written out */
function Ranking({title, description, rows, total, empty = "Aucune donnée sur la période."}: {
    title: string; description?: string; rows: {label: string; count: number; detail?: string}[]; total: number; empty?: string;
}) {
    const max = Math.max(1, ...rows.map(r => r.count));
    return (
        <Card>
            <CardHeader>
                <CardTitle className="text-base">{title}</CardTitle>
                {description && <CardDescription>{description}</CardDescription>}
            </CardHeader>
            <CardContent>
                {rows.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : (
                    <ul className="space-y-2">
                        {rows.map(r => (
                            <li key={r.label} className="text-sm">
                                <div className="flex items-baseline justify-between gap-3">
                                    <span className="min-w-0 truncate" title={r.label}>{r.label}</span>
                                    <span className="shrink-0 tabular-nums text-muted-foreground">
                                        {number(r.count)}{total ? ` · ${percent(r.count / total)}` : ""}
                                    </span>
                                </div>
                                {r.detail && <div className="truncate text-xs text-muted-foreground">{r.detail}</div>}
                                <div className="mt-1 h-1.5 rounded-full bg-muted" aria-hidden>
                                    <div className="h-full rounded-full" style={{width: `${(r.count / max) * 100}%`, backgroundColor: GREEN}}/>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </CardContent>
        </Card>
    );
}

export function AudienceView() {
    const [days, setDays] = useState<AudiencePeriod>(30);
    const [report, setReport] = useState<AudienceReport | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    // Bumped after an import of counter.dev's history, to read the figures again
    const [version, setVersion] = useState(0);

    useEffect(() => {
        let active = true;
        void getAudienceReport(days).then(res => {
            if (!active) return;
            if ("error" in res) setError(res.error);
            else {
                setError(null);
                setReport(res.report);
            }
            setLoading(false);
        });
        return () => {
            active = false;
        };
    }, [days, version]);

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <Select value={String(days)} onValueChange={v => {
                    setLoading(true);
                    setDays(Number(v) as AudiencePeriod);
                }}>
                    <SelectTrigger className="w-52" aria-label="Période"><SelectValue/></SelectTrigger>
                    <SelectContent>
                        {PERIODS.map(p => <SelectItem key={p.value} value={String(p.value)}>{p.label}</SelectItem>)}
                    </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                    Comparé à la période précédente de même durée. Les données sont effacées après 25 mois.
                </p>
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p>
                : !report ? <Skeleton className="h-96 w-full"/>
                    : <Report report={report} loading={loading} days={days} onHistoryChange={() => setVersion(v => v + 1)}/>}
        </div>
    );
}

function Report({report, loading, days, onHistoryChange}: {report: AudienceReport; loading: boolean; days: AudiencePeriod; onHistoryChange: () => void}) {
    const {totals, previous, imported} = report;
    const visits = totals.visits;
    const allVisits = visits + imported.visits;
    const chartData = report.days.map(d => ({
        ...d,
        label: format(parseISO(d.day), days > 90 ? "MMM yyyy" : "d MMM", {locale: fr}),
    }));
    // Twelve months day by day is unreadable: by week
    const series = days > 90 ? byWeek(chartData) : chartData;

    return (
        <div className={cn("space-y-6 transition-opacity", loading && "opacity-60")} aria-busy={loading}>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
                <Figure icon={Users} label="Visites" value={number(allVisits)} hint={imported.visits ? `dont ${number(imported.visits)} counter.dev` : undefined}>
                    <Variation now={allVisits} before={previous.visits + imported.previous}/>
                </Figure>
                <Figure icon={Eye} label="Pages vues" value={number(totals.pageViews)}><Variation now={totals.pageViews} before={previous.pageViews}/></Figure>
                <Figure icon={Footprints} label="Pages par visite" value={totals.pagesPerVisit.toLocaleString("fr-FR", {maximumFractionDigits: 1})}/>
                <Figure icon={LogOut} label="Visites d'une page" value={percent(totals.bounceRate)} hint="taux de rebond"/>
                <Figure icon={Clock} label="Durée moyenne" value={duration(totals.avgVisitSeconds)} hint="pages à l'écran"/>
            </div>

            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Visites dans le temps</CardTitle>
                    <CardDescription>{days > 90 ? "Par semaine" : "Par jour"}, à l&apos;heure de Paris</CardDescription>
                </CardHeader>
                <CardContent>
                    <ChartContainer config={chartConfig} className="h-[260px] w-full">
                        <AreaChart data={series} margin={{left: 4, right: 12}}>
                            <CartesianGrid vertical={false} strokeDasharray="3 3"/>
                            <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24}/>
                            <YAxis tickLine={false} axisLine={false} tickMargin={8} allowDecimals={false} width={36}/>
                            <ChartTooltip content={<ChartTooltipContent/>}/>
                            <Area type="monotone" dataKey="pageViews" stroke={BLUE} fill={BLUE} fillOpacity={0.08} strokeWidth={2}/>
                            <Area type="monotone" dataKey="visits" stroke={GREEN} fill={GREEN} fillOpacity={0.15} strokeWidth={2}/>
                            {imported.visits > 0 && <Area type="monotone" dataKey="imported" stroke={GREY} fill={GREY} fillOpacity={0.1} strokeWidth={2} strokeDasharray="4 3"/>}
                        </AreaChart>
                    </ChartContainer>
                </CardContent>
            </Card>

            {report.years && <YearsChart years={report.years}/>}

            <Tabs defaultValue="sources">
                <TabsList className="flex-wrap">
                    <TabsTrigger value="sources">Provenance</TabsTrigger>
                    <TabsTrigger value="pages">Pages</TabsTrigger>
                    <TabsTrigger value="journeys">Parcours</TabsTrigger>
                    <TabsTrigger value="tech">Appareils et lieux</TabsTrigger>
                    <TabsTrigger value="history">Historique</TabsTrigger>
                </TabsList>
                <TabsContent value="sources" className="mt-4"><Sources report={report}/></TabsContent>
                <TabsContent value="pages" className="mt-4"><Pages report={report}/></TabsContent>
                <TabsContent value="journeys" className="mt-4"><Journeys report={report}/></TabsContent>
                <TabsContent value="tech" className="mt-4"><Tech report={report}/></TabsContent>
                <TabsContent value="history" className="mt-4"><HistoryPanel onChange={onHistoryChange}/></TabsContent>
            </Tabs>
        </div>
    );
}

function byWeek<T extends {day: string; label: string; visits: number; pageViews: number; imported: number}>(days: T[]) {
    const weeks: {label: string; visits: number; pageViews: number; imported: number}[] = [];
    days.forEach((d, i) => {
        if (i % 7 === 0) weeks.push({label: format(parseISO(d.day), "d MMM", {locale: fr}), visits: 0, pageViews: 0, imported: 0});
        const w = weeks[weeks.length - 1];
        w.visits += d.visits;
        w.pageViews += d.pageViews;
        w.imported += d.imported;
    });
    return weeks;
}

/** Each month's visits this year and the two before, whatever the period chosen above */
function YearsChart({years}: {years: NonNullable<AudienceReport["years"]>}) {
    const config: ChartConfig = Object.fromEntries(years.years.map((y, i) => [`y${y}`, {label: String(y), theme: {light: YEAR_COLORS[i], dark: YEAR_COLORS[i]}}]));
    const data = years.months.map(m => ({
        label: MONTHS[m.month - 1],
        ...Object.fromEntries(years.years.map((y, i) => [`y${y}`, m.visits[i]])),
    }));
    const hasData = years.months.some(m => m.visits.some(v => v !== null));
    return (
        <Card>
            <CardHeader>
                <CardTitle className="text-base">Visites par mois, sur trois ans</CardTitle>
                <CardDescription>
                    Chaque mois comparé au même mois des deux années précédentes. Le mois en cours n&apos;est pas terminé.
                    {years.imported && " Avant notre propre mesure, les chiffres viennent de counter.dev (robots compris)."}
                </CardDescription>
            </CardHeader>
            <CardContent>
                {!hasData ? <p className="text-sm text-muted-foreground">Pas encore de visites à comparer. L&apos;onglet Historique importe celles de counter.dev.</p> : (
                    <ChartContainer config={config} className="h-[260px] w-full">
                        <LineChart data={data} margin={{left: 4, right: 12}}>
                            <CartesianGrid vertical={false} strokeDasharray="3 3"/>
                            <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8}/>
                            <YAxis tickLine={false} axisLine={false} tickMargin={8} allowDecimals={false} width={40}/>
                            <ChartTooltip content={<ChartTooltipContent/>}/>
                            {years.years.map((y, i) => (
                                <Line key={y} type="monotone" dataKey={`y${y}`} stroke={YEAR_COLORS[i]} strokeWidth={i === 2 ? 2.5 : 2}
                                      dot={{r: 3}} connectNulls={false}/>
                            ))}
                        </LineChart>
                    </ChartContainer>
                )}
                <div className="mt-2 flex flex-wrap justify-center gap-4 text-xs text-muted-foreground">
                    {years.years.map((y, i) => (
                        <span key={y} className="inline-flex items-center gap-1.5">
                            <span className="inline-block h-0.5 w-4 rounded" style={{backgroundColor: YEAR_COLORS[i]}} aria-hidden/> {y}
                        </span>
                    ))}
                </div>
            </CardContent>
        </Card>
    );
}

function Sources({report}: {report: AudienceReport}) {
    const total = report.totals.visits;
    return (
        <div className="grid gap-4 lg:grid-cols-2">
            <Ranking title="D'où viennent les visites"
                     description="Accès direct : adresse tapée, favori, lien d'une application ou d'un document sans provenance."
                     rows={report.sources.map(s => ({label: SOURCE_LABELS[s.source as Source] ?? s.source, count: s.count}))} total={total}/>
            <Ranking title="Sites qui envoient des visites"
                     description="Moteurs de recherche, réseaux sociaux et sites qui ont un lien vers le nôtre."
                     rows={report.referrers.map(r => ({
                         label: r.host.startsWith("android-app:") ? `Application Android (${r.host.slice(12)})` : r.host,
                         count: r.count,
                         detail: SOURCE_LABELS[r.source as Source],
                     }))} total={total}/>
            <Card className="lg:col-span-2">
                <CardHeader>
                    <CardTitle className="text-base">Campagnes</CardTitle>
                    <CardDescription>
                        Les liens marqués avec utm_source, utm_medium et utm_campaign, par exemple
                        <code className="mx-1 rounded bg-muted px-1">letrefle.org/?utm_source=instagram&amp;utm_campaign=recrutement</code>
                        dans une publication ou une affiche.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    {report.campaigns.length === 0 ? <p className="text-sm text-muted-foreground">Aucun lien de campagne sur la période.</p> : (
                        <Table>
                            <TableHeader><TableRow>
                                <TableHead>Source</TableHead><TableHead>Support</TableHead><TableHead>Campagne</TableHead>
                                <TableHead className="text-right">Visites</TableHead>
                            </TableRow></TableHeader>
                            <TableBody>
                                {report.campaigns.map((c, i) => (
                                    <TableRow key={i}>
                                        <TableCell>{c.source ?? "—"}</TableCell>
                                        <TableCell>{c.medium ?? "—"}</TableCell>
                                        <TableCell>{c.campaign ?? "—"}</TableCell>
                                        <TableCell className="text-right tabular-nums">{number(c.count)}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}

function Pages({report}: {report: AudienceReport}) {
    return (
        <Card>
            <CardHeader>
                <CardTitle className="text-base">Pages consultées</CardTitle>
                <CardDescription>
                    Entrées : visites qui commencent sur la page (souvent depuis un moteur de recherche). Sorties :
                    visites qui s&apos;y arrêtent. Temps moyen : la page affichée à l&apos;écran.
                </CardDescription>
            </CardHeader>
            <CardContent>
                {report.pages.length === 0 ? <p className="text-sm text-muted-foreground">Aucune page vue sur la période.</p> : (
                    <Table>
                        <TableHeader><TableRow>
                            <TableHead>Page</TableHead>
                            <TableHead className="text-right">Vues</TableHead>
                            <TableHead className="text-right">Visites</TableHead>
                            <TableHead className="text-right">Entrées</TableHead>
                            <TableHead className="text-right">Sorties</TableHead>
                            <TableHead className="text-right">Temps moyen</TableHead>
                        </TableRow></TableHeader>
                        <TableBody>
                            {report.pages.map(p => (
                                <TableRow key={p.path}>
                                    <TableCell className="max-w-72 truncate font-mono text-xs" title={p.path}>{pageName(p.path)}</TableCell>
                                    <TableCell className="text-right tabular-nums">{number(p.views)}</TableCell>
                                    <TableCell className="text-right tabular-nums">{number(p.visits)}</TableCell>
                                    <TableCell className="text-right tabular-nums">{number(p.entries)}</TableCell>
                                    <TableCell className="text-right tabular-nums">
                                        {number(p.exits)} <span className="text-xs text-muted-foreground">({percent(p.exits / p.views)})</span>
                                    </TableCell>
                                    <TableCell className="text-right tabular-nums">{duration(p.avgSeconds)}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </CardContent>
        </Card>
    );
}

function Journeys({report}: {report: AudienceReport}) {
    const pages = report.pages.map(p => p.path);
    const [page, setPage] = useState<string | null>(null);
    const selected = page && pages.includes(page) ? page : pages[0] ?? null;
    const {before, after, views} = (() => {
        const into = report.transitions.filter(t => t.to === selected && t.from !== selected);
        const out = report.transitions.filter(t => t.from === selected && t.to !== selected);
        const sum = (l: {count: number}[]) => l.reduce((s, t) => s + t.count, 0);
        return {
            before: into.map(t => ({label: t.from === null ? "Début de la visite" : pageName(t.from), count: t.count})),
            after: out.map(t => ({label: t.to === null ? "Fin de la visite" : pageName(t.to), count: t.count})),
            views: Math.max(sum(into), sum(out)),
        };
    })();

    return (
        <div className="space-y-4">
            <FlowChart flows={report.entryFlows}/>
            <div className="grid gap-4 lg:grid-cols-2">
                <Ranking title="Premières pages" description="Où commencent les visites."
                         rows={report.entryPages.map(e => ({label: pageName(e.key), count: e.count}))} total={report.totals.visits}/>
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Parcours les plus fréquents</CardTitle>
                        <CardDescription>Les quatre premières pages de chaque visite, dans l&apos;ordre.</CardDescription>
                    </CardHeader>
                    <CardContent>
                        {report.journeys.length === 0 ? <p className="text-sm text-muted-foreground">Aucune visite sur la période.</p> : (
                            <ol className="space-y-2">
                                {report.journeys.map((j, i) => (
                                    <li key={i} className="flex items-start justify-between gap-3 text-sm">
                                        <span className="flex min-w-0 flex-wrap items-center gap-1">
                                            {j.pages.map((p, k) => (
                                                <span key={k} className="inline-flex items-center gap-1">
                                                    {k > 0 && <ArrowRight className="size-3 text-muted-foreground" aria-label="puis"/>}
                                                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{pageName(p)}</span>
                                                </span>
                                            ))}
                                        </span>
                                        <span className="shrink-0 tabular-nums text-muted-foreground">{number(j.count)}</span>
                                    </li>
                                ))}
                            </ol>
                        )}
                    </CardContent>
                </Card>
            </div>

            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Avant et après une page</CardTitle>
                    <CardDescription>D&apos;où arrivent les visiteurs de cette page, et où ils cliquent ensuite.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    {selected === null ? <p className="text-sm text-muted-foreground">Aucune page vue sur la période.</p> : <>
                        <Select value={selected} onValueChange={setPage}>
                            <SelectTrigger className="w-full max-w-md" aria-label="Page"><SelectValue/></SelectTrigger>
                            <SelectContent>
                                {pages.map(p => <SelectItem key={p} value={p}>{pageName(p)}</SelectItem>)}
                            </SelectContent>
                        </Select>
                        <div className="grid gap-4 md:grid-cols-2">
                            <Ranking title="Arrivent de" rows={before} total={views}/>
                            <Ranking title="Vont ensuite vers" rows={after} total={views}/>
                        </div>
                    </>}
                </CardContent>
            </Card>
        </div>
    );
}

function Tech({report}: {report: AudienceReport}) {
    const total = report.totals.visits;
    const hoursConfig: ChartConfig = {visits: {label: "Visites", theme: {light: GREEN, dark: GREEN}}};
    return (
        <div className="grid gap-4 lg:grid-cols-3">
            <Ranking title="Appareils" rows={report.devices.map(d => ({label: DEVICE_LABELS[d.device] ?? d.device, count: d.count}))} total={total}/>
            <Ranking title="Navigateurs" rows={report.browsers.map(b => ({label: b.key || "Autre", count: b.count}))} total={total}/>
            <Ranking title="Systèmes" rows={report.os.map(o => ({label: o.key || "Autre", count: o.count}))} total={total}/>
            <Ranking title="Pays et régions"
                     rows={report.regions.map(r => ({label: regionLabel(r.key || null), count: r.count}))} total={total}/>
            <Ranking title="Langues du navigateur" rows={report.languages.map(l => ({label: languageLabel(l.key || null), count: l.count}))} total={total}/>
            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-1.5 text-base"><MousePointerClick className="size-4" aria-hidden/> Heures des visites</CardTitle>
                    <CardDescription>Début des visites, heure de Paris</CardDescription>
                </CardHeader>
                <CardContent>
                    <ChartContainer config={hoursConfig} className="h-[200px] w-full">
                        <BarChart data={report.hours.map(h => ({...h, hourLabel: `${h.hour} h`}))}>
                            <CartesianGrid vertical={false} strokeDasharray="3 3"/>
                            <XAxis dataKey="hourLabel" tickLine={false} axisLine={false} interval={2} fontSize={10}/>
                            <YAxis hide allowDecimals={false}/>
                            <ChartTooltip content={<ChartTooltipContent/>}/>
                            <Bar dataKey="visits" fill={GREEN} radius={2}/>
                        </BarChart>
                    </ChartContainer>
                </CardContent>
            </Card>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground lg:col-span-3">
                <LogIn className="size-3.5" aria-hidden/>
                Les membres connectés à Solar et les robots ne sont pas comptés, ni les visiteurs qui ont refusé la mesure
                (politique de confidentialité) ou dont le navigateur le demande. Une visite qui se termine par une
                connexion à Solar est effacée.
            </p>
        </div>
    );
}
