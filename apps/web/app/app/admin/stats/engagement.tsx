"use client";

import {useCallback, useEffect, useState} from "react";
import {format, parseISO} from "date-fns";
import {fr} from "date-fns/locale";
import {Flag, Trash2} from "lucide-react";
import {CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis} from "recharts";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {ChartConfig, ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent} from "@/components/ui/chart";
import {Input} from "@/components/ui/input";
import {Skeleton} from "@/components/ui/skeleton";
import {apiFetch} from "@/lib/api";
import {LoadError} from "@/components/ui/load-error";

/**
 * The volunteers' engagement (GET /v1/admin/stats/engagement): counts and rates over the period
 * chosen above, never a person. Dates can be marked on the curves ("Campagne de recrutement",
 * "Nouvelle formation") to see whether a lever moved them.
 */

type Point = {
    date: string;
    listeners: number;
    present: number;
    active: number;
    presenceHours: number;
    ecoutes: number;
    ecoutesPerListener: number | null;
    retention: number | null;
    fillRate: number | null;
    withdrawals: number;
    newAccounts: number;
    closedAccounts: number;
    reinforcementCalls: number;
    reinforcementAnswers: number;
};

type Engagement = {
    points: Point[];
    summary: {
        active: number;
        listeners: number;
        presenceHours: number;
        ecoutes: number;
        topFifthShare: number | null;
        fillRate: number | null;
        withdrawals: number;
        newAccounts: number;
        closedAccounts: number;
        reinforcementCalls: number;
        reinforcementAnswers: number;
    };
    snapshot: {withAccess: number; active30: number; signedIn30: number; dormant90: number; neverActive: number};
    markers: {id: string; date: string; label: string}[];
};

const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)} %`);

const peopleConfig = {
    active: {label: "Actifs", color: "#8cc088"},
    listeners: {label: "Ont pris une écoute", color: "#60a5fa"},
    present: {label: "Présents en permanence", color: "#a78bfa"},
} satisfies ChartConfig;

const ratesConfig = {
    retention: {label: "Fidélisation", color: "#8cc088"},
    fillRate: {label: "Remplissage du planning", color: "#f59e0b"},
} satisfies ChartConfig;

const flowConfig = {
    newAccounts: {label: "Comptes créés", color: "#8cc088"},
    closedAccounts: {label: "Comptes supprimés", color: "#f87171"},
    withdrawals: {label: "Désinscriptions demandées", color: "#f59e0b"},
} satisfies ChartConfig;

function Figure({label, value, hint}: { label: string; value: string; hint?: string }) {
    return (
        <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">{label}</CardTitle></CardHeader>
            <CardContent>
                <div className="text-2xl font-bold tabular-nums">{value}</div>
                {hint && <p className="text-xs text-muted-foreground mt-1">{hint}</p>}
            </CardContent>
        </Card>
    );
}

export function EngagementSection({from, to, interval}: { from: Date; to: Date; interval: string }) {
    const [data, setData] = useState<Engagement | null>(null);
    const [failed, setFailed] = useState(false);
    const [markerDate, setMarkerDate] = useState("");
    const [markerLabel, setMarkerLabel] = useState("");

    const load = useCallback(() => {
        const query = `?start=${encodeURIComponent(from.toISOString())}&end=${encodeURIComponent(to.toISOString())}&interval=${interval}`;
        return apiFetch(`/v1/admin/stats/engagement${query}`).then((res: Engagement) => {
            setData(res);
            setFailed(false);
        }, () => {
            setData(null);
            setFailed(true);
        });
    }, [from, to, interval]);

    useEffect(() => {
        const timer = setTimeout(() => void load(), 0);
        return () => clearTimeout(timer);
    }, [load]);

    const label = (key: string) => format(parseISO(key), interval === "month" ? "MMM yy" : "d MMM", {locale: fr});
    // A marker shows on the point of the period it falls in
    const markerPoint = (iso: string) => {
        const t = new Date(iso).getTime();
        const points = data?.points ?? [];
        let key = points[0]?.date;
        for (const p of points) if (parseISO(p.date).getTime() <= t) key = p.date;
        return key;
    };

    const addMarker = async () => {
        if (!markerDate || !markerLabel.trim()) return;
        try {
            await apiFetch("/v1/admin/stats/markers", {
                method: "POST",
                body: JSON.stringify({date: new Date(`${markerDate}T12:00:00`).toISOString(), label: markerLabel.trim()}),
            });
            setMarkerDate("");
            setMarkerLabel("");
            await load();
            toast.success("Repère ajouté");
        } catch {
            toast.error("Le repère n'a pas pu être ajouté");
        }
    };

    const removeMarker = async (id: string) => {
        try {
            await apiFetch(`/v1/admin/stats/markers/${encodeURIComponent(id)}`, {method: "DELETE"});
            await load();
        } catch {
            toast.error("Le repère n'a pas pu être supprimé");
        }
    };

    if (failed) return <LoadError title="L'engagement n'a pas pu être chargé" onRetry={() => void load()}/>;
    if (!data) {
        return <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-28"/>)}</div>;
    }

    const {summary, snapshot, markers} = data;
    const points = data.points.map(p => ({...p, label: label(p.date)}));
    // Every other label one line lower, so that two close markers stay readable
    const markerLines = markers.map((m, i) => (
        <ReferenceLine key={m.id} x={label(markerPoint(m.date) ?? m.date)} stroke="#64748b" strokeDasharray="4 4"
                       label={{value: m.label, position: "insideTopLeft", fontSize: 11, fill: "currentColor", dy: (i % 2) * 14}}/>
    ));
    const axes = (
        <>
            <CartesianGrid vertical={false} strokeDasharray="3 3"/>
            <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24}/>
        </>
    );

    return (
        <div className="space-y-4">
            <div>
                <h3 className="text-lg font-bold">Engagement des bénévoles</h3>
                <p className="text-sm text-muted-foreground">
                    Des effectifs et des taux, jamais les chiffres d&apos;une personne. Un bénévole est actif s&apos;il a pris une écoute
                    ou est venu à une permanence pendant la période.
                </p>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                <Figure label="Comptes avec accès" value={String(snapshot.withAccess)} hint="Aujourd'hui"/>
                <Figure label="Actifs sur 30 jours" value={String(snapshot.active30)} hint={`${snapshot.signedIn30} connectés sur 30 jours`}/>
                <Figure label="Inactifs depuis 90 jours" value={String(snapshot.dormant90)} hint="Ni écoute, ni permanence, ni connexion"/>
                <Figure label="Jamais actifs" value={String(snapshot.neverActive)} hint="Compte de plus de 30 jours"/>
                <Figure label="Concentration" value={pct(summary.topFifthShare)} hint="Des écoutes prises par le cinquième le plus actif"/>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                <Figure label="Bénévoles actifs" value={String(summary.active)} hint={`${summary.listeners} ont pris au moins une écoute`}/>
                <Figure label="Heures de présence" value={String(Math.round(summary.presenceHours))} hint="En permanence, sur la période"/>
                <Figure label="Remplissage du planning" value={pct(summary.fillRate)} hint="Places pourvues sur places offertes"/>
                <Figure label="Arrivées et départs" value={`+${summary.newAccounts} / −${summary.closedAccounts}`} hint="Comptes créés / supprimés"/>
                <Figure label="Appels à renfort" value={String(summary.reinforcementCalls)}
                        hint={`${summary.reinforcementAnswers} arrivée${summary.reinforcementAnswers > 1 ? "s" : ""} dans les 30 min`}/>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <Card>
                    <CardHeader>
                        <CardTitle className="text-sm font-semibold">Bénévoles actifs</CardTitle>
                        <CardDescription>Par période : qui a pris une écoute, qui est venu en permanence</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <ChartContainer config={peopleConfig} className="h-[260px] w-full">
                            <LineChart data={points} margin={{top: 16, right: 12, left: 0, bottom: 0}}>
                                {axes}
                                <YAxis tickLine={false} axisLine={false} allowDecimals={false} width={32}/>
                                <ChartTooltip content={<ChartTooltipContent/>}/>
                                <ChartLegend content={<ChartLegendContent/>}/>
                                {markerLines}
                                <Line dataKey="active" stroke={peopleConfig.active.color} strokeWidth={2} dot={false}/>
                                <Line dataKey="listeners" stroke={peopleConfig.listeners.color} strokeWidth={2} dot={false}/>
                                <Line dataKey="present" stroke={peopleConfig.present.color} strokeWidth={2} dot={false}/>
                            </LineChart>
                        </ChartContainer>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="text-sm font-semibold">Fidélisation et planning</CardTitle>
                        <CardDescription>Part des actifs de la période précédente encore actifs ; places pourvues</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <ChartContainer config={ratesConfig} className="h-[260px] w-full">
                            <LineChart data={points.map(p => ({
                                ...p,
                                retention: p.retention === null ? null : Math.round(p.retention * 100),
                                fillRate: p.fillRate === null ? null : Math.round(p.fillRate * 100),
                            }))} margin={{top: 16, right: 12, left: 0, bottom: 0}}>
                                {axes}
                                <YAxis tickLine={false} axisLine={false} domain={[0, 100]} unit=" %" width={44}/>
                                <ChartTooltip content={<ChartTooltipContent/>}/>
                                <ChartLegend content={<ChartLegendContent/>}/>
                                {markerLines}
                                <Line dataKey="retention" stroke={ratesConfig.retention.color} strokeWidth={2} dot={false} connectNulls/>
                                <Line dataKey="fillRate" stroke={ratesConfig.fillRate.color} strokeWidth={2} dot={false} connectNulls/>
                            </LineChart>
                        </ChartContainer>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="text-sm font-semibold">Arrivées, départs et désinscriptions</CardTitle>
                        <CardDescription>Comptes créés et supprimés, demandes de désinscription d&apos;une permanence</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <ChartContainer config={flowConfig} className="h-[260px] w-full">
                            <LineChart data={points} margin={{top: 16, right: 12, left: 0, bottom: 0}}>
                                {axes}
                                <YAxis tickLine={false} axisLine={false} allowDecimals={false} width={32}/>
                                <ChartTooltip content={<ChartTooltipContent/>}/>
                                <ChartLegend content={<ChartLegendContent/>}/>
                                {markerLines}
                                <Line dataKey="newAccounts" stroke={flowConfig.newAccounts.color} strokeWidth={2} dot={false}/>
                                <Line dataKey="closedAccounts" stroke={flowConfig.closedAccounts.color} strokeWidth={2} dot={false}/>
                                <Line dataKey="withdrawals" stroke={flowConfig.withdrawals.color} strokeWidth={2} dot={false}/>
                            </LineChart>
                        </ChartContainer>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="text-sm font-semibold flex items-center gap-2"><Flag className="size-4" aria-hidden="true"/>Repères</CardTitle>
                        <CardDescription>
                            Marquez ce que vous essayez (campagne de recrutement, nouvelle formation, changement d&apos;horaires…) :
                            le repère apparaît sur les courbes, pour voir si elles bougent ensuite.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        <div className="flex flex-wrap gap-2">
                            <Input type="date" value={markerDate} onChange={e => setMarkerDate(e.target.value)} className="w-[160px]" aria-label="Date du repère"/>
                            <Input value={markerLabel} onChange={e => setMarkerLabel(e.target.value)} maxLength={120} placeholder="Campagne de recrutement"
                                   className="flex-1 min-w-[180px]" aria-label="Ce qui a été essayé"/>
                            <Button variant="outline" onClick={() => void addMarker()} disabled={!markerDate || !markerLabel.trim()}>Ajouter</Button>
                        </div>
                        {markers.length === 0
                            ? <p className="text-sm text-muted-foreground">Aucun repère sur cette période.</p>
                            : (
                                <ul className="space-y-1">
                                    {markers.map(m => (
                                        <li key={m.id} className="flex items-center gap-3 text-sm">
                                            <span className="text-muted-foreground tabular-nums w-24">{format(parseISO(m.date), "d MMM yyyy", {locale: fr})}</span>
                                            <span className="flex-1">{m.label}</span>
                                            <Button variant="ghost" size="icon" className="size-7" aria-label={`Supprimer le repère ${m.label}`}
                                                    onClick={() => void removeMarker(m.id)}>
                                                <Trash2 className="size-4"/>
                                            </Button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
