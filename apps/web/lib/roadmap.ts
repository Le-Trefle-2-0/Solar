/**
 * Feuille de route (/app/feuille-de-route): the versions planned on GitHub (open milestones,
 * « Release 1.1.0 ») and, in each, what the members are meant to see: the issues labelled
 * `roadmap`, and those that come from a member's report (`signalement`). The rest (technical
 * tasks, dependencies) only counts in the progress.
 */

import {compareVersions} from "@/lib/versions";
import {github, type GithubIssue, type GithubMilestone, labelNames, versionOfMilestone} from "@/lib/github";

/** Seconds GitHub's answers are kept: the page is read often, the roadmap changes slowly */
const CACHE_SECONDS = 600;

export const SHOWN_LABELS = ["roadmap", "signalement"] as const;

export interface RoadmapItem {
    number: number;
    title: string;
    done: boolean;
    kind: "fix" | "feature" | "other";
    /** Reported by a member from Solar */
    reported: boolean;
    url: string;
}

export interface RoadmapVersion {
    number: number;
    title: string;
    version: string | null;
    description: string | null;
    dueOn: string | null;
    /** Every issue of the milestone, shown or not */
    open: number;
    closed: number;
    items: RoadmapItem[];
    url: string;
}

export function roadmapItem(issue: GithubIssue): RoadmapItem | null {
    if (issue.pull_request) return null;
    const labels = labelNames(issue);
    if (!labels.some(l => (SHOWN_LABELS as readonly string[]).includes(l))) return null;
    return {
        number: issue.number,
        title: issue.title,
        done: issue.state === "closed",
        kind: labels.includes("bug") ? "fix" : labels.includes("enhancement") ? "feature" : "other",
        reported: labels.includes("signalement"),
        url: issue.html_url,
    };
}

/** Versions first, the nearest first; milestones that name no version after them */
export function byVersion(a: Pick<RoadmapVersion, "version" | "title">, b: Pick<RoadmapVersion, "version" | "title">) {
    if (a.version && b.version) return compareVersions(a.version, b.version);
    if (a.version) return -1;
    if (b.version) return 1;
    return a.title.localeCompare(b.title, "fr");
}

/** What is still to do first, then what is done */
const itemOrder = (a: RoadmapItem, b: RoadmapItem) => Number(a.done) - Number(b.done) || a.number - b.number;

export function roadmapVersion(milestone: GithubMilestone, issues: GithubIssue[]): RoadmapVersion {
    return {
        number: milestone.number,
        title: milestone.title,
        version: versionOfMilestone(milestone.title),
        description: milestone.description?.trim() || null,
        dueOn: milestone.due_on,
        open: milestone.open_issues,
        closed: milestone.closed_issues,
        items: issues.map(roadmapItem).filter((i): i is RoadmapItem => !!i).sort(itemOrder),
        url: milestone.html_url,
    };
}

/** Still to come: a milestone of a version already behind the one in service was left open by mistake */
export const isAhead = (version: Pick<RoadmapVersion, "version">, current: string | null) =>
    !version.version || !current || compareVersions(version.version, current) >= 0;

/** The planned versions, read from GitHub (cached) */
export async function loadRoadmap(current: string | null): Promise<RoadmapVersion[]> {
    const milestones = (await github<GithubMilestone[]>("/milestones?state=open&per_page=20", {revalidate: CACHE_SECONDS}))
        .filter(m => isAhead({version: versionOfMilestone(m.title)}, current));
    const versions = await Promise.all(milestones.map(async m => {
        const issues = await github<GithubIssue[]>(`/issues?milestone=${m.number}&state=all&per_page=100`, {revalidate: CACHE_SECONDS});
        return roadmapVersion(m, issues);
    }));
    return versions.sort(byVersion);
}
