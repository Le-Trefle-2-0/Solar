import {prisma} from '../prisma.js';
import {pushBugReport} from './push.js';
import type {BugNotice} from './bugReportNotice.js';

export type {BugNotice} from './bugReportNotice.js';

/**
 * Reported problems that became GitHub issues (Administration › Système › Problèmes signalés):
 * every few minutes Solar reads each linked issue again, so the member sees in Paramètres ›
 * Signaler un problème where it is, and gets a notice when it is taken up and when it is fixed.
 *
 * The report's status only follows the issue when the issue opens or closes: in between, the
 * developer may still set it by hand (En cours, Planifié…).
 */

const CHECK_MS = 5 * 60_000;
/** A closed issue is read again now and then, in case it is reopened */
const CLOSED_RECHECK_MS = 6 * 60 * 60_000;
/** Issues read per pass at most (GitHub allows 5000 requests an hour with a token, 60 without) */
const MAX_PER_PASS = 40;

export type BugStatus = 'NEW' | 'IN_PROGRESS' | 'PLANNED' | 'DEFERRED' | 'RESOLVED';

export interface IssueState {
    title: string;
    state: 'open' | 'closed';
    stateReason: string | null;
    milestone: string | null;
}

export interface LinkedReport {
    status: BugStatus;
    githubState: string | null;
    githubCheckedAt: Date | null;
    resolvedAt: Date | null;
}

/** « Release 1.1.0 » → « 1.1.0 »; null when the milestone names no version */
export function versionOfMilestone(title: string | null | undefined): string | null {
    return title?.match(/(\d+\.\d+\.\d+)/)?.[1] ?? null;
}

/**
 * What changes on a report from what its issue is now, and what the member is told. Closed as
 * done: resolved, fixed in its milestone's version. Closed as not planned: put off. Closed as a
 * duplicate: unchanged (the other issue is the one to follow). Reopened: planned again.
 */
export function syncedFields(report: LinkedReport, issue: IssueState, now: Date) {
    const first = report.githubCheckedAt === null;
    const changed = first || report.githubState !== issue.state;
    const done = issue.state === 'closed' && (issue.stateReason === 'completed' || !issue.stateReason);
    const putOff = issue.state === 'closed' && issue.stateReason === 'not_planned';

    let status = report.status;
    if (changed) {
        if (done) status = 'RESOLVED';
        else if (putOff) status = 'DEFERRED';
        else if (issue.state === 'open' && (report.status === 'NEW' || report.status === 'RESOLVED' || report.status === 'DEFERRED')) status = 'PLANNED';
    }
    const fixedIn = done ? versionOfMilestone(issue.milestone) : null;
    const data = {
        githubTitle: issue.title.slice(0, 300),
        githubState: issue.state,
        githubMilestone: issue.milestone?.slice(0, 100) ?? null,
        githubCheckedAt: now,
        fixedIn,
        status,
        ...(status === 'RESOLVED' && report.status !== 'RESOLVED' ? {resolvedAt: now, resolvedById: null} : {}),
        ...(status !== 'RESOLVED' && report.status === 'RESOLVED' ? {resolvedAt: null, resolvedById: null} : {}),
    };

    let notice: BugNotice | null = null;
    if (status === 'RESOLVED' && (first || report.status !== 'RESOLVED')) notice = {kind: 'fixed', version: fixedIn};
    else if (first && issue.state === 'open') notice = {kind: 'taken', milestone: versionOfMilestone(issue.milestone)};
    return {data, notice};
}

interface GithubIssueResponse {
    title: string;
    state: 'open' | 'closed';
    state_reason?: string | null;
    milestone?: {title: string} | null;
}

const repo = () => {
    const value = process.env.GITHUB_REPO?.trim();
    return value && /^[\w.-]+\/[\w.-]+$/.test(value) ? value : 'Le-Trefle-2-0/Solar';
};

/** One issue as GitHub has it now; null when it is gone (deleted, or moved out of the repository) */
export async function fetchIssue(number: number): Promise<IssueState | null> {
    const token = process.env.GITHUB_ISSUES_TOKEN?.trim();
    const res = await fetch(`https://api.github.com/repos/${repo()}/issues/${number}`, {
        headers: {
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'Solar',
            ...(token ? {Authorization: `Bearer ${token}`} : {}),
        },
        signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404 || res.status === 410) return null;
    if (!res.ok) throw new Error(`GitHub ${res.status} on issue #${number}`);
    const body = await res.json() as GithubIssueResponse;
    return {title: body.title, state: body.state, stateReason: body.state_reason ?? null, milestone: body.milestone?.title ?? null};
}

export interface SyncDeps {
    fetchIssue: (number: number) => Promise<IssueState | null>;
    notify: (userId: string, notice: BugNotice) => void;
    now?: () => Date;
}

/** One pass: the linked reports due for a reading, one request per issue. Returns the reports updated. */
export async function syncBugReports(deps: SyncDeps = {fetchIssue, notify: pushBugReport}): Promise<number> {
    const now = deps.now?.() ?? new Date();
    const reports = await prisma.bugReport.findMany({
        where: {
            githubIssue: {not: null},
            OR: [
                {githubCheckedAt: null},
                {githubState: {not: 'closed'}},
                {githubState: null},
                {githubCheckedAt: {lt: new Date(now.getTime() - CLOSED_RECHECK_MS)}},
            ],
        },
        orderBy: {githubCheckedAt: {sort: 'asc', nulls: 'first'}},
        select: {id: true, userId: true, githubIssue: true, status: true, githubState: true, githubCheckedAt: true, resolvedAt: true},
        take: MAX_PER_PASS * 5,
    });
    const byIssue = new Map<number, typeof reports>();
    for (const r of reports) byIssue.set(r.githubIssue!, [...(byIssue.get(r.githubIssue!) ?? []), r]);

    let updated = 0;
    for (const [number, linked] of [...byIssue].slice(0, MAX_PER_PASS)) {
        let issue: IssueState | null;
        try {
            issue = await deps.fetchIssue(number);
        } catch (e) {
            console.warn('[bug-reports]', e instanceof Error ? e.message : e);
            // GitHub is down or refuses (rate limit): the next pass tries again
            return updated;
        }
        for (const report of linked) {
            if (!issue) {
                // The issue is gone: the report no longer follows it, and keeps its status
                await prisma.bugReport.update({
                    where: {id: report.id},
                    data: {githubIssue: null, githubTitle: null, githubState: null, githubMilestone: null, githubCheckedAt: null, fixedIn: null},
                });
                continue;
            }
            const {data, notice} = syncedFields(report as LinkedReport, issue, now);
            await prisma.bugReport.update({where: {id: report.id}, data});
            updated++;
            if (notice && report.userId) deps.notify(report.userId, notice);
        }
    }
    return updated;
}

export function startBugReportSync() {
    const run = () => syncBugReports()
        .then(n => {
            if (n) console.debug(`[bug-reports] ${n} report(s) read from GitHub`);
        })
        .catch(e => console.warn('[bug-reports]', e));
    void run();
    return setInterval(run, CHECK_MS).unref();
}
