"use client";

import {useEffect, useState} from "react";
import {format, parseISO} from "date-fns";
import {fr} from "date-fns/locale";
import {HeartPulse} from "lucide-react";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Skeleton} from "@/components/ui/skeleton";
import {apiFetch} from "@/lib/api";
import {cn} from "@/lib/utils";

/** GET /v1/admin/team-load (apps/api/src/lib/teamLoad.ts): counts only */
type TeamLoad = {
    month: {
        from: string;
        volunteers: number;
        permanences: number;
        buckets: {label: string; volunteers: number}[];
        overloaded: number;
        topFifthShare: number | null;
    };
    weeks: {from: string; volunteers: number; heavy: number; overCap: number | null}[];
    trend: {from: string; volunteers: number; perVolunteer: number | null; overloaded: number}[];
    cap: number;
    thresholds: {month: number; week: number};
};

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

function Figure({label, value, hint, alert}: {label: string; value: string; hint?: string; alert?: boolean}) {
    return (
        <Card className={cn(alert && "border-amber-500/50 bg-amber-500/5")}>
            <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">{label}</CardTitle></CardHeader>
            <CardContent>
                <div className="text-2xl font-bold tabular-nums">{value}</div>
                {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
            </CardContent>
        </Card>
    );
}

export function TeamLoadView() {
    const [load, setLoad] = useState<TeamLoad | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        apiFetch("/v1/admin/team-load").then(
            (res: {load?: TeamLoad}) => (res?.load ? setLoad(res.load) : setFailed(true)),
            () => setFailed(true),
        );
    }, []);

    if (failed) return <p className="text-sm text-muted-foreground">Les chiffres n&apos;ont pas pu être chargés. Réessayez dans un instant.</p>;
    if (!load) {
        return (
            <div className="grid gap-4 md:grid-cols-3">
                {[0, 1, 2].map(i => <Skeleton key={i} className="h-28"/>)}
            </div>
        );
    }

    const month = format(parseISO(load.month.from), "MMMM yyyy", {locale: fr});
    const maxBucket = Math.max(1, ...load.month.buckets.map(b => b.volunteers));
    const thisWeek = load.weeks[load.weeks.length - 1];
    const overloaded = load.month.overloaded;

    return (
        <div className="space-y-6">
            {/* The sentence to act on, first */}
            <Card className={overloaded ? "border-amber-500/50" : undefined}>
                <CardContent className="flex items-start gap-3 pt-6">
                    <HeartPulse className={cn("mt-0.5 size-5 shrink-0", overloaded ? "text-amber-600" : "text-emerald-600")} aria-hidden/>
                    <p className="text-sm">
                        {overloaded
                            ? <><strong>{plural(overloaded, "bénévole a", "bénévoles ont")}</strong> plus de {load.thresholds.month} permanences en {month} (faites ou prévues). Un mot de leur référent·e peut aider à souffler.</>
                            : <>Personne n&apos;a plus de {load.thresholds.month} permanences en {month}.</>}
                        {thisWeek && thisWeek.heavy > 0 && <> Cette semaine, {plural(thisWeek.heavy, "bénévole fait", "bénévoles font")} {load.thresholds.week} permanences ou plus.</>}
                    </p>
                </CardContent>
            </Card>

            <div className="grid gap-4 md:grid-cols-3">
                <Figure label={`Bénévoles en permanence (${month})`} value={String(load.month.volunteers)}
                        hint={plural(load.month.permanences, "permanence assurée ou prévue", "permanences assurées ou prévues")}/>
                <Figure label={`Plus de ${load.thresholds.month} permanences ce mois-ci`} value={String(overloaded)} alert={overloaded > 0}
                        hint="Bénévoles concerné·e·s, sans nom"/>
                <Figure label="Part du cinquième le plus sollicité"
                        value={load.month.topFifthShare === null ? "—" : `${Math.round(load.month.topFifthShare * 100)} %`}
                        hint="Des permanences du mois assurées par 20 % des bénévoles : plus c'est haut, plus la charge repose sur peu de monde"/>
            </div>

            <Card>
                <CardHeader>
                    <CardTitle>Permanences par bénévole en {month}</CardTitle>
                    <CardDescription>Combien de bénévoles dans chaque tranche. Les tranches ne disent pas qui.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                    {load.month.buckets.map(b => (
                        <div key={b.label} className="grid grid-cols-[6rem_1fr_3rem] items-center gap-3 text-sm">
                            <span className="text-muted-foreground">{b.label}</span>
                            <span className="h-3 overflow-hidden rounded-full bg-muted" aria-hidden>
                                <span className={cn("block h-full rounded-full", b.label.startsWith("7") ? "bg-amber-500" : "bg-primary")}
                                      style={{width: `${(b.volunteers / maxBucket) * 100}%`}}/>
                            </span>
                            <span className="text-right tabular-nums">{b.volunteers}</span>
                        </div>
                    ))}
                </CardContent>
            </Card>

            <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                    <CardHeader>
                        <CardTitle>Les quatre dernières semaines</CardTitle>
                        <CardDescription>
                            Semaines chargées : {load.thresholds.week} permanences ou plus.
                            {load.cap ? ` Limite fixée : ${load.cap} par semaine.` : " Aucune limite par semaine n'est fixée (Configuration › Planning)."}
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <table className="w-full text-sm">
                            <thead className="text-left text-xs text-muted-foreground">
                            <tr><th className="pb-2 font-medium">Semaine du</th><th className="pb-2 font-medium text-right">Bénévoles</th><th className="pb-2 font-medium text-right">Chargé·e·s</th>{load.cap > 0 && <th className="pb-2 font-medium text-right">Au-delà</th>}</tr>
                            </thead>
                            <tbody>
                            {load.weeks.map(w => (
                                <tr key={w.from} className="border-t">
                                    <td className="py-2">{format(parseISO(w.from), "d MMMM", {locale: fr})}</td>
                                    <td className="py-2 text-right tabular-nums">{w.volunteers}</td>
                                    <td className={cn("py-2 text-right tabular-nums", w.heavy > 0 && "font-semibold text-amber-700 dark:text-amber-400")}>{w.heavy}</td>
                                    {load.cap > 0 && <td className="py-2 text-right tabular-nums">{w.overCap}</td>}
                                </tr>
                            ))}
                            </tbody>
                        </table>
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader>
                        <CardTitle>Sur six mois</CardTitle>
                        <CardDescription>Moyenne de permanences par bénévole présent·e, et bénévoles au-delà de {load.thresholds.month}.</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <table className="w-full text-sm">
                            <thead className="text-left text-xs text-muted-foreground">
                            <tr><th className="pb-2 font-medium">Mois</th><th className="pb-2 font-medium text-right">Bénévoles</th><th className="pb-2 font-medium text-right">Moyenne</th><th className="pb-2 font-medium text-right">Au-delà de {load.thresholds.month}</th></tr>
                            </thead>
                            <tbody>
                            {load.trend.map(m => (
                                <tr key={m.from} className="border-t">
                                    <td className="py-2 capitalize">{format(parseISO(m.from), "MMM yyyy", {locale: fr})}</td>
                                    <td className="py-2 text-right tabular-nums">{m.volunteers}</td>
                                    <td className="py-2 text-right tabular-nums">{m.perVolunteer === null ? "—" : String(m.perVolunteer).replace(".", ",")}</td>
                                    <td className={cn("py-2 text-right tabular-nums", m.overloaded > 0 && "font-semibold text-amber-700 dark:text-amber-400")}>{m.overloaded}</td>
                                </tr>
                            ))}
                            </tbody>
                        </table>
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
