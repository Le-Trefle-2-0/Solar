import type {EntryFlow} from "./report";

/**
 * The flow chart of Audience du site (Parcours): from a first page, where the visits go next, page
 * after page, as a Sankey diagram. Only the main tendencies: at each step, the pages reached by
 * fewer than `minShare` of the first page's visits are grouped as « Autres pages », and those
 * visits are not followed further. Pure, tested on its own (audience.test.ts).
 */

export type FlowNode = {
    /** Unique per column: `${step}:${page}`, `${step}:other`, `${step}:end` */
    key: string;
    name: string;
    step: number;
    kind: "page" | "other" | "end";
    count: number;
};

export type FlowLink = {
    source: number;
    target: number;
    value: number;
    /** The page chosen right after the first one, which colours the flow; null for those that stop or scatter */
    branch: string | null;
};

export type FlowChart = {nodes: FlowNode[]; links: FlowLink[]; visits: number; branches: string[]; hidden: number};

const OTHER = "Autres pages";
const END = "Fin de la visite";

/** The visits of a single page (the bounces, as in the report's bounce rate) left out */
export function withoutBounces(flow: EntryFlow): EntryFlow {
    const sequences = flow.sequences.filter(s => s.pages.length > 1);
    return {...flow, sequences, visits: sequences.reduce((n, s) => n + s.count, 0)};
}

export function buildFlowChart(flow: EntryFlow, minShare = 0.05, pageName: (path: string) => string = p => p): FlowChart {
    const visits = flow.visits;
    const threshold = Math.max(1, Math.ceil(visits * minShare));
    const nodes: FlowNode[] = [];
    const index = new Map<string, number>();
    const node = (key: string, name: string, step: number, kind: FlowNode["kind"]) => {
        let i = index.get(key);
        if (i === undefined) {
            i = nodes.push({key, name, step, kind, count: 0}) - 1;
            index.set(key, i);
        }
        return i;
    };
    const linkCounts = new Map<string, FlowLink>();
    const link = (source: number, target: number, branch: string | null, count: number) => {
        const key = `${source}>${target}>${branch ?? ""}`;
        const l = linkCounts.get(key);
        if (l) l.value += count;
        else linkCounts.set(key, {source, target, value: count, branch});
    };

    // The visits still followed, each group at its node of the previous column
    type Group = {pages: string[]; ended: boolean; count: number; at: number; branch: string | null};
    const entry = node(`0:${flow.entry}`, pageName(flow.entry), 0, "page");
    nodes[entry].count = visits;
    let alive: Group[] = flow.sequences.map(s => ({...s, at: entry, branch: null}));
    let hidden = 0;

    for (let step = 1; alive.length; step++) {
        // How many of the followed visits reach each page at this step
        const reach = new Map<string, number>();
        for (const g of alive) {
            const page = g.pages[step];
            if (page !== undefined) reach.set(page, (reach.get(page) ?? 0) + g.count);
        }
        const next: Group[] = [];
        for (const g of alive) {
            const page = g.pages[step];
            if (page === undefined) {
                // The visit ended within the pages followed, or went on beyond them
                if (g.ended) {
                    const end = node(`${step}:end`, END, step, "end");
                    nodes[end].count += g.count;
                    link(g.at, end, g.branch, g.count);
                }
                continue;
            }
            if ((reach.get(page) ?? 0) < threshold) {
                const other = node(`${step}:other`, OTHER, step, "other");
                nodes[other].count += g.count;
                link(g.at, other, g.branch, g.count);
                hidden += g.count;
                continue;
            }
            const target = node(`${step}:${page}`, pageName(page), step, "page");
            nodes[target].count += g.count;
            const branch = step === 1 ? page : g.branch;
            link(g.at, target, branch, g.count);
            next.push({...g, at: target, branch});
        }
        alive = next;
    }

    // The branches by size, for their colours
    const branchSize = new Map<string, number>();
    for (const l of linkCounts.values()) {
        if (l.branch && nodes[l.source].step === 0) branchSize.set(l.branch, (branchSize.get(l.branch) ?? 0) + l.value);
    }
    const branches = [...branchSize].sort((a, b) => b[1] - a[1]).map(([b]) => b);
    return {nodes, links: [...linkCounts.values()], visits, branches, hidden};
}
