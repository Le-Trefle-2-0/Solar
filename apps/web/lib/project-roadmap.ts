/**
 * Feuille de route as a timeline, like the « Release 1.x » views of the GitHub project
 * (github.com/orgs/Le-Trefle-2-0/projects/1): for one version (milestone), each feature (parent
 * issue) and its tasks, with a bar from their « Start date » to their « Target date », coloured by
 * their « Status »; the milestone's due date and today marked.
 *
 * Read with GitHub's GraphQL API, which needs a token even for a public project:
 * GITHUB_PROJECT_TOKEN, or GITHUB_ISSUES_TOKEN (a fine-grained token of the organisation with
 * Projects: read). Without one, the page falls back to the milestones (lib/roadmap.ts).
 */

import {compareVersions} from "@/lib/versions";
import {versionOfMilestone} from "@/lib/github";

export const DEFAULT_PROJECT = "Le-Trefle-2-0/1";

export type TaskStatus = "done" | "active" | "urgent" | "long" | "todo";

export interface ProjectTask {
    number: number;
    title: string;
    url: string;
    closed: boolean;
    status: TaskStatus;
    /** « YYYY-MM-DD », inclusive */
    start: string | null;
    end: string | null;
    milestone: string | null;
    milestoneDue: string | null;
    parent: {number: number; title: string; url: string} | null;
}

export interface FeatureGroup {
    /** null: the tasks that belong to no feature */
    feature: {number: number; title: string; url: string; closed: boolean} | null;
    start: string | null;
    end: string | null;
    done: number;
    tasks: ProjectTask[];
}

export interface Timeline {
    version: string;
    milestone: string;
    due: string | null;
    /** First and last day shown, inclusive */
    from: string;
    to: string;
    groups: FeatureGroup[];
    total: number;
    done: number;
}

/** The project's Status, in words for the members; Long Term Production is « En continu » */
export function taskStatus(status: string | null | undefined, closed: boolean): TaskStatus {
    if (closed || status === "Done") return "done";
    if (status === "Urgent") return "urgent";
    if (status === "Active Production") return "active";
    if (status === "Long Term Production") return "long";
    return "todo";
}

const DAY = 86_400_000;
export const dayOf = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
export const isoOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => isoOf(dayOf(iso) + n * DAY);
export const daysBetween = (a: string, b: string) => Math.round((dayOf(b) - dayOf(a)) / DAY);

const minIso = (list: (string | null)[]) => list.filter((d): d is string => !!d).sort()[0] ?? null;
const maxIso = (list: (string | null)[]) => list.filter((d): d is string => !!d).sort().at(-1) ?? null;

/** The versions the project plans, still to come (or the one in service), nearest first */
export function projectVersions(tasks: ProjectTask[], current: string | null): Array<{version: string; milestone: string}> {
    const seen = new Map<string, string>();
    for (const t of tasks) {
        const v = versionOfMilestone(t.milestone);
        if (v && !seen.has(v)) seen.set(v, t.milestone!);
    }
    return [...seen]
        .filter(([v]) => !current || compareVersions(v, current) >= 0)
        .sort(([a], [b]) => compareVersions(a, b))
        .map(([version, milestone]) => ({version, milestone}));
}

/**
 * One version's timeline: its tasks grouped under their feature (parent issue), the features in
 * the order they start, those without dates at the end; the span from the first start to the last
 * end or the due date, with a few days around.
 */
export function buildTimeline(tasks: ProjectTask[], version: string, today: string): Timeline | null {
    const own = tasks.filter(t => versionOfMilestone(t.milestone) === version);
    if (own.length === 0) return null;
    const milestone = own[0].milestone!;
    const due = own.find(t => t.milestoneDue)?.milestoneDue?.slice(0, 10) ?? null;
    const byNumber = new Map(tasks.map(t => [t.number, t]));

    // A feature that is itself a task of this version heads its group instead of being one of its rows
    const featureNumbers = new Set(own.flatMap(t => t.parent ? [t.parent.number] : []));
    const groups = new Map<number | null, FeatureGroup>();
    for (const t of own) {
        if (featureNumbers.has(t.number)) continue;
        const key = t.parent?.number ?? null;
        if (!groups.has(key)) {
            const head = key === null ? null : byNumber.get(key);
            groups.set(key, {
                feature: t.parent ? {...t.parent, closed: head?.closed ?? false} : null,
                start: head?.start ?? null, end: head?.end ?? null, done: 0, tasks: [],
            });
        }
        groups.get(key)!.tasks.push(t);
    }
    for (const n of featureNumbers) {
        const head = byNumber.get(n);
        if (head && versionOfMilestone(head.milestone) === version && !groups.has(n)) {
            groups.set(n, {feature: {number: n, title: head.title, url: head.url, closed: head.closed}, start: head.start, end: head.end, done: 0, tasks: []});
        }
    }
    const list = [...groups.values()].map(g => {
        const tasks = [...g.tasks].sort((a, b) => (a.start ?? "9").localeCompare(b.start ?? "9") || a.number - b.number);
        return {
            ...g,
            tasks,
            start: minIso([g.start, ...tasks.map(t => t.start)]),
            end: maxIso([g.end, ...tasks.map(t => t.end)]),
            done: tasks.filter(t => t.status === "done").length,
        };
    });
    list.sort((a, b) => Number(a.feature === null) - Number(b.feature === null) || (a.start ?? "9").localeCompare(b.start ?? "9"));

    const starts = list.map(g => g.start);
    const ends = list.map(g => g.end);
    // Today shown too when it is near (within 45 days): where the version stands
    const near = (d: string | null) => !!d && Math.abs(daysBetween(today, d)) <= 45;
    const planned = minIso([...starts, due]);
    const first = !planned ? today : today < planned && near(planned) ? today : planned;
    const end = maxIso([...ends, due]);
    const last = !end ? addDays(first, 28) : today > end && near(end) ? today : end;
    const rows = list.flatMap(g => g.tasks);
    return {
        version, milestone, due,
        from: addDays(first, -3),
        to: addDays(last < first ? first : last, 4),
        groups: list,
        total: rows.length,
        done: rows.filter(t => t.status === "done").length,
    };
}

/** Where a day falls on the timeline, in % of its width (its start) */
export function position(timeline: Pick<Timeline, "from" | "to">, iso: string): number {
    const span = daysBetween(timeline.from, timeline.to) + 1;
    return Math.min(100, Math.max(0, daysBetween(timeline.from, iso) / span * 100));
}

/** A bar's left and width in %, from its first day to the end of its last; null without dates */
export function bar(timeline: Pick<Timeline, "from" | "to">, start: string | null, end: string | null) {
    const a = start ?? end, b = end ?? start;
    if (!a || !b) return null;
    const left = position(timeline, a < b ? a : b);
    const right = position(timeline, addDays(a < b ? b : a, 1));
    return {left, width: Math.max(right - left, 0.8)};
}

/** The months across the timeline, for its head: where each starts (%) and its name */
export function months(timeline: Pick<Timeline, "from" | "to">): Array<{left: number; label: string}> {
    const out: Array<{left: number; label: string; days: number}> = [];
    let d = new Date(dayOf(timeline.from));
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
    while (isoOf(d.getTime()) <= timeline.to) {
        const iso = isoOf(d.getTime());
        const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
        const shownFrom = iso < timeline.from ? timeline.from : iso;
        out.push({
            left: position(timeline, shownFrom),
            label: d.toLocaleDateString("fr-FR", {month: "long", year: "numeric", timeZone: "UTC"}),
            days: daysBetween(shownFrom, isoOf(next.getTime())),
        });
        d = next;
    }
    // A month cut to a few days at the start leaves its name to the next one
    return out.filter((m, i) => i > 0 || m.days >= 10 || out.length === 1).map(({left, label}) => ({left, label}));
}

/** Mondays across the timeline: the light lines of each week */
export function mondays(timeline: Pick<Timeline, "from" | "to">): Array<{left: number; day: number}> {
    const out: Array<{left: number; day: number}> = [];
    for (let iso = timeline.from; iso <= timeline.to; iso = addDays(iso, 1)) {
        if (new Date(dayOf(iso)).getUTCDay() === 1) out.push({left: position(timeline, iso), day: +iso.slice(8, 10)});
    }
    return out;
}

// ---- Reading the project from GitHub

interface RawItem {
    content: null | {
        __typename: string;
        number?: number; title?: string; url?: string; state?: string;
        milestone?: {title: string; dueOn: string | null} | null;
        parent?: {number: number; title: string; url: string} | null;
    };
    fieldValues: {nodes: Array<{date?: string; name?: string; field?: {name?: string}}>};
}

/** One item of the project as a task; null for drafts and pull requests */
export function taskOf(item: RawItem): ProjectTask | null {
    const c = item.content;
    if (!c || c.__typename !== "Issue" || !c.number || !c.title || !c.url) return null;
    const fields: Record<string, string> = {};
    for (const v of item.fieldValues.nodes) {
        const name = v.field?.name;
        if (name) fields[name] = v.date ?? v.name ?? "";
    }
    const closed = c.state === "CLOSED";
    return {
        number: c.number,
        title: c.title,
        url: c.url,
        closed,
        status: taskStatus(fields["Status"], closed),
        start: fields["Start date"] || null,
        end: fields["Target date"] || null,
        milestone: c.milestone?.title ?? null,
        milestoneDue: c.milestone?.dueOn ?? null,
        parent: c.parent ? {number: c.parent.number, title: c.parent.title, url: c.parent.url} : null,
    };
}

const QUERY = `query($owner: String!, $number: Int!, $after: String) {
  organization(login: $owner) { projectV2(number: $number) { items(first: 100, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes {
      content { __typename ... on Issue { number title url state milestone { title dueOn } parent { number title url } } }
      fieldValues(first: 20) { nodes {
        ... on ProjectV2ItemFieldDateValue { date field { ... on ProjectV2FieldCommon { name } } }
        ... on ProjectV2ItemFieldSingleSelectValue { name field { ... on ProjectV2FieldCommon { name } } }
      } }
    }
  } } }
}`;

export const projectToken = () => (process.env.GITHUB_PROJECT_TOKEN || process.env.GITHUB_ISSUES_TOKEN || "").trim() || null;

/** GITHUB_PROJECT: « organisation/number » of the project */
function projectRef(): {owner: string; number: number} {
    const [owner, number] = (process.env.GITHUB_PROJECT?.trim() || DEFAULT_PROJECT).split("/");
    return /^[\w.-]+$/.test(owner ?? "") && Number(number) > 0 ? {owner, number: Number(number)} : {owner: "Le-Trefle-2-0", number: 1};
}
export const projectOwner = () => projectRef().owner;
export const projectNumber = () => projectRef().number;

const CACHE_MS = 10 * 60_000;
let cache: {at: number; tasks: ProjectTask[]} | null = null;

/** Every issue of the project, kept 10 minutes; null without a token */
export async function loadProjectTasks(): Promise<ProjectTask[] | null> {
    const token = projectToken();
    if (!token) return null;
    if (cache && Date.now() - cache.at < CACHE_MS) return cache.tasks;
    const {owner, number} = projectRef();
    const tasks: ProjectTask[] = [];
    let after: string | null = null;
    for (let page = 0; page < 20; page++) {
        const res = await fetch("https://api.github.com/graphql", {
            method: "POST",
            headers: {Authorization: `Bearer ${token}`, "Content-Type": "application/json", "User-Agent": "Solar"},
            body: JSON.stringify({query: QUERY, variables: {owner, number, after}}),
            cache: "no-store",
            signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) throw new Error(`GitHub GraphQL ${res.status}`);
        const body = await res.json() as {
            errors?: Array<{message: string}>;
            data?: {organization?: {projectV2?: {items: {pageInfo: {hasNextPage: boolean; endCursor: string}; nodes: RawItem[]}}}};
        };
        const items = body.data?.organization?.projectV2?.items;
        if (!items) throw new Error(body.errors?.[0]?.message ?? "GitHub project not found");
        for (const n of items.nodes) {
            const t = taskOf(n);
            if (t) tasks.push(t);
        }
        if (!items.pageInfo.hasNextPage) break;
        after = items.pageInfo.endCursor;
    }
    cache = {at: Date.now(), tasks};
    return tasks;
}
