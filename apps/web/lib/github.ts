/**
 * Solar's GitHub repository, from the website's server: the issues a reported problem becomes
 * (Administration › Système › Problèmes signalés) and the roadmap the members read (Feuille de route).
 *
 * The repository is public: nothing a member wrote goes there unless the developer wrote it in the
 * issue themself. GITHUB_ISSUES_TOKEN (a fine-grained token on this repository alone, Issues: read
 * and write) is needed to create or link an issue; the roadmap reads without it, within GitHub's
 * limit for anonymous requests (it is cached).
 */

import type {BugKind} from "@/lib/bug-reports";

export const DEFAULT_REPO = "Le-Trefle-2-0/Solar";

export const githubRepo = () => {
    const repo = process.env.GITHUB_REPO?.trim();
    return repo && /^[\w.-]+\/[\w.-]+$/.test(repo) ? repo : DEFAULT_REPO;
};

/** Whether issues may be created and linked from Solar */
export const canWriteIssues = () => !!process.env.GITHUB_ISSUES_TOKEN?.trim();

export interface GithubMilestone {
    number: number;
    title: string;
    description: string | null;
    state: "open" | "closed";
    open_issues: number;
    closed_issues: number;
    due_on: string | null;
    html_url: string;
}

export interface GithubIssue {
    number: number;
    title: string;
    state: "open" | "closed";
    state_reason?: "completed" | "not_planned" | "reopened" | "duplicate" | null;
    html_url: string;
    labels: Array<{name: string} | string>;
    milestone: GithubMilestone | null;
    closed_at: string | null;
    /** Present on pull requests, which the issues API lists too */
    pull_request?: unknown;
}

export class GithubError extends Error {
    constructor(public status: number, message: string) {
        super(message);
    }
}

/** One call to GitHub's REST API; `revalidate`: seconds Next.js keeps the answer (GET only) */
export async function github<T>(path: string, init: {method?: string; body?: unknown; revalidate?: number | false} = {}): Promise<T> {
    const token = process.env.GITHUB_ISSUES_TOKEN?.trim();
    const res = await fetch(`https://api.github.com/repos/${githubRepo()}${path}`, {
        method: init.method ?? "GET",
        headers: {
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "Solar",
            ...(token ? {Authorization: `Bearer ${token}`} : {}),
            ...(init.body !== undefined ? {"Content-Type": "application/json"} : {}),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(10_000),
        ...(init.method && init.method !== "GET" ? {cache: "no-store" as const}
            : init.revalidate === false || init.revalidate === undefined ? {cache: "no-store" as const}
                : {next: {revalidate: init.revalidate, tags: ["github"]}}),
    });
    if (!res.ok) throw new GithubError(res.status, `GitHub ${res.status} on ${path}`);
    return await res.json() as T;
}

export const labelNames = (issue: Pick<GithubIssue, "labels">) =>
    issue.labels.map(l => typeof l === "string" ? l : l.name);

/** « Release 1.1.0 » → « 1.1.0 »; null when the milestone names no version */
export function versionOfMilestone(title: string | null | undefined): string | null {
    return title?.match(/(\d+\.\d+\.\d+)/)?.[1] ?? null;
}

/** The labels an issue gets from what the report is about; `signalement` marks those a member reported */
export function labelsFor(kind: BugKind | null, roadmap: boolean): string[] {
    return [kind === "IMPROVEMENT" ? "enhancement" : "bug", "signalement", ...(roadmap ? ["roadmap"] : [])];
}

export const ISSUE_TITLE_MAX = 200;
export const ISSUE_BODY_MAX = 20_000;

/**
 * What goes to GitHub: only the title and text the developer wrote (never the member's name,
 * screenshots, logs or page), and a line saying where it comes from.
 */
export function issueBody(text: string, reportId: string): string {
    const trimmed = text.trim();
    return `${trimmed}${trimmed ? "\n\n" : ""}---\n_Signalé par un·e bénévole depuis Solar (signalement \`${reportId}\`)._`;
}

/** An issue number typed by the developer: « 123 », « #123 » or the issue's address */
export function parseIssueRef(input: string): number | null {
    const text = input.trim();
    const match = text.match(/^#?(\d{1,7})$/) ?? text.match(/\/issues\/(\d{1,7})(?:[/?#].*)?$/);
    const n = match ? Number(match[1]) : NaN;
    return Number.isInteger(n) && n > 0 ? n : null;
}
