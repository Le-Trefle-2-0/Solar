"use client";

import {useState} from "react";
import {Sankey, type SankeyNodeProps as NodeProps} from "recharts";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {Switch} from "@/components/ui/switch";
import {buildFlowChart, withoutBounces, type FlowNode} from "@/lib/audience/flows";
import type {EntryFlow} from "@/lib/audience/report";

/** The flows' colours, one per page chosen right after the first one; grey for the rest */
const BRANCH_COLORS = ["#e5484d", "#3e63dd", "#30a46c", "#f5a524", "#8e4ec6", "#12a594", "#d6409f", "#978365"];
const GREY = "#a1a1aa";

const SHARES = [
    {value: "0.02", label: "Détaillé (2 %)"},
    {value: "0.05", label: "Tendances (5 %)"},
    {value: "0.1", label: "L'essentiel (10 %)"},
];

const pageName = (path: string) => path === "/" ? "Accueil" : path;
const short = (s: string, n = 26) => s.length > n ? `${s.slice(0, n - 1)}…` : s;

/**
 * Parcours › « Où vont les visiteurs » : from a first page, the next pages of its visits as a
 * Sankey diagram, the marginal pages grouped so that the main tendencies stand out.
 */
export function FlowChart({flows: allFlows}: {flows: EntryFlow[]}) {
    const [entry, setEntry] = useState<string | null>(null);
    const [share, setShare] = useState("0.05");
    const [hideBounces, setHideBounces] = useState(false);
    const flows = hideBounces ? allFlows.map(withoutBounces) : allFlows;
    const flow = flows.find(f => f.entry === entry) ?? flows[0];

    if (!flow) {
        return (
            <Card>
                <CardHeader><CardTitle className="text-base">Où vont les visiteurs</CardTitle></CardHeader>
                <CardContent><p className="text-sm text-muted-foreground">Aucune visite sur la période.</p></CardContent>
            </Card>
        );
    }

    const chart = buildFlowChart(flow, Number(share), pageName);
    const color = (branch: string | null) => {
        const i = branch ? chart.branches.indexOf(branch) : -1;
        return i >= 0 ? BRANCH_COLORS[i % BRANCH_COLORS.length] : GREY;
    };
    const lastStep = Math.max(...chart.nodes.map(n => n.step));
    const perColumn = Math.max(...Array.from({length: lastStep + 1}, (_, s) => chart.nodes.filter(n => n.step === s).length));
    const height = Math.max(320, perColumn * 64);
    const data = {
        nodes: chart.nodes,
        links: chart.links.map(l => ({source: l.source, target: l.target, value: l.value, stroke: color(l.branch)})),
    };
    // Recharts keys its links by source, target and value: two flows of the same size between the same
    // two pages share a key, and React then leaves one behind when the data changes. A new chart for
    // each set of data instead.
    const chartKey = JSON.stringify([chart.nodes.map(n => [n.key, n.count]), data.links]);
    const firstSteps = chart.nodes.filter(n => n.step === 1).sort((a, b) => b.count - a.count);

    return (
        <Card>
            <CardHeader>
                <CardTitle className="text-base">Où vont les visiteurs</CardTitle>
                <CardDescription>
                    À partir d&apos;une première page, les trois pages consultées ensuite. Les pages atteintes par moins
                    de {Math.round(Number(share) * 100)} % des visites sont regroupées dans « Autres pages » et ne sont pas suivies plus loin.
                    {hideBounces && " Les visites d'une seule page (rebonds) sont exclues."}
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                    <Select value={flow.entry} onValueChange={setEntry}>
                        <SelectTrigger className="w-full max-w-sm" aria-label="Première page"><SelectValue/></SelectTrigger>
                        <SelectContent>
                            {flows.map(f => (
                                <SelectItem key={f.entry} value={f.entry}>
                                    {pageName(f.entry)} · {f.visits.toLocaleString("fr-FR")} visite{f.visits > 1 ? "s" : ""}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Select value={share} onValueChange={setShare}>
                        <SelectTrigger className="w-48" aria-label="Niveau de détail"><SelectValue/></SelectTrigger>
                        <SelectContent>
                            {SHARES.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                        </SelectContent>
                    </Select>
                    <label className="flex cursor-pointer items-center gap-2 text-sm">
                        <Switch checked={hideBounces} onCheckedChange={setHideBounces}/>
                        Exclure les rebonds
                    </label>
                </div>

                {chart.visits === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                        Toutes les visites commencées sur « {pageName(flow.entry)} » sont des rebonds.
                    </p>
                ) : (
                    <>
                        <div className="w-full overflow-x-auto">
                            <div className="min-w-[720px]">
                                <Sankey key={chartKey} width="100%" height={height} data={data} align="left" sort
                                        nodeWidth={10} nodePadding={28} iterations={64}
                                        margin={{top: 8, right: 170, bottom: 8, left: 120}}
                                        link={{strokeOpacity: 0.4}}
                                        node={({key, ...props}: NodeProps) => (
                                            // Recharts puts the key among the props: React wants it apart
                                            <FlowNodeShape key={key} {...props} total={chart.visits}/>
                                        )}>
                                </Sankey>
                            </div>
                        </div>

                        {/* The first step in words, for screen readers and exact figures */}
                        <p className="text-sm text-muted-foreground">
                            Depuis « {pageName(flow.entry)} » ({flow.visits.toLocaleString("fr-FR")} visite{flow.visits > 1 ? "s" : ""}{hideBounces && " hors rebonds"}) :{" "}
                            {firstSteps.map((n, i) => (
                                <span key={n.key}>
                                    {i > 0 && ", "}
                                    <span className="text-foreground">{n.name}</span> {Math.round(n.count / chart.visits * 100)} %
                                </span>
                            ))}.
                        </p>
                    </>
                )}
            </CardContent>
        </Card>
    );
}

function FlowNodeShape({x, y, width, height, payload, total}: NodeProps & {total: number}) {
    const node = payload as unknown as FlowNode;
    const fill = node.kind === "page" ? "#52525b" : GREY;
    const share = Math.round(node.count / total * 100);
    const midY = y + height / 2;
    // The first page's label on its left, out of the flows' way
    const first = node.step === 0;
    const textX = first ? x - 8 : x + width + 6;
    const anchor = first ? "end" : "start";
    return (
        <g>
            <rect x={x} y={y} width={width} height={Math.max(height, 2)} rx={2} fill={fill}
                  fillOpacity={node.kind === "page" ? 0.9 : 0.6}/>
            <text x={textX} y={midY - 2} fontSize={12} textAnchor={anchor} fontWeight={first ? 600 : undefined}
                  className={node.kind === "page" ? "fill-foreground" : "fill-muted-foreground"}>
                <title>{node.name}</title>
                {short(node.name, first ? 16 : 26)}
            </text>
            <text x={textX} y={midY + 12} fontSize={11} textAnchor={anchor} className="fill-muted-foreground">
                {node.count.toLocaleString("fr-FR")} · {share} %
            </text>
        </g>
    );
}
