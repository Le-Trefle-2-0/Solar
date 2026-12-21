#!/usr/bin/env node
/**
 * Is this version ready to be released? Run by the PR checks on a pull request to stable (job
 * « Lint et versions »), which fails when it is not:
 *
 *   - the version is above stable's (Actions › Release prepares it), or the release would not be made;
 *   - changelog/<version>.md is written (scripts/changelog.mjs): the members' « Nouveautés »;
 *   - the « Release x.y.z » milestone on GitHub has no issue left open: a warning only (an issue may
 *     move to the next version), listed one by one.
 *
 *   node scripts/release-check.mjs --base <stable's version>
 *
 * Reads the milestone with GH_TOKEN (or GITHUB_TOKEN) and GITHUB_REPOSITORY; without them, skips it.
 * Writes a checklist to the job's summary in a workflow.
 */

import {appendFileSync, existsSync, readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {compareVersions} from './version.mjs';
import {changelogPath, problems} from './changelog.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * What stands between this version and its release: errors block the pull request, warnings are
 * only shown. `openIssues`: null when the milestone could not be read (or there is none).
 */
export function readiness({version, base, changelogProblems, milestone, openIssues}) {
    const errors = [];
    const warnings = [];
    const lines = [];

    if (!base) {
        warnings.push('La version de stable est inconnue : vérifiez qu\'elle est bien plus basse.');
        lines.push(`- ❔ Version ${version} (celle de stable inconnue)`);
    } else if (compareVersions(version, base) > 0) {
        lines.push(`- ✅ Version ${version}, au-dessus de stable (${base})`);
    } else {
        errors.push(`La version ${version} n'est pas au-dessus de celle de stable (${base}) : lancez Actions › Release (patch, minor ou major) pour la préparer, sinon aucune release ne sera publiée.`);
        lines.push(`- ❌ Version ${version}, pas au-dessus de stable (${base})`);
    }

    if (changelogProblems.length === 0) {
        lines.push(`- ✅ Nouveautés écrites (changelog/${version}.md)`);
    } else {
        errors.push(...changelogProblems);
        lines.push(`- ❌ Nouveautés de la ${version} : ${changelogProblems.length} problème${changelogProblems.length > 1 ? 's' : ''}`);
    }

    if (openIssues === null) {
        lines.push(`- ❔ Jalon « Release ${version} » non vérifié`);
    } else if (openIssues.length === 0) {
        lines.push(`- ✅ Jalon « ${milestone} » : tout est fermé`);
    } else {
        for (const i of openIssues) warnings.push(`#${i.number} « ${i.title} » est encore ouverte dans le jalon « ${milestone} » : à fermer, ou à passer à la version suivante.`);
        lines.push(`- ⚠️ Jalon « ${milestone} » : ${openIssues.length} issue${openIssues.length > 1 ? 's' : ''} encore ouverte${openIssues.length > 1 ? 's' : ''}`);
    }
    return {errors, warnings, lines};
}

/** The milestone whose title names this version, and its open issues (pull requests left out) */
async function milestoneOf(version) {
    const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
    const repo = process.env.GITHUB_REPOSITORY;
    if (!token || !repo) return {milestone: null, openIssues: null};
    const get = async (path) => {
        const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
            headers: {Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28'},
        });
        if (!res.ok) throw new Error(`GitHub ${res.status} on ${path}`);
        return res.json();
    };
    try {
        const milestones = await get('/milestones?state=all&per_page=100');
        const found = milestones.find(m => m.title.match(/(\d+\.\d+\.\d+)/)?.[1] === version);
        if (!found) return {milestone: null, openIssues: null};
        const issues = await get(`/issues?milestone=${found.number}&state=open&per_page=100`);
        return {milestone: found.title, openIssues: issues.filter(i => !i.pull_request).map(i => ({number: i.number, title: i.title}))};
    } catch (e) {
        console.log(`::warning::Jalon de la ${version} non lu : ${e.message}`);
        return {milestone: null, openIssues: null};
    }
}

async function main(argv) {
    const baseAt = argv.indexOf('--base');
    const base = baseAt >= 0 ? argv[baseAt + 1] || null : null;
    const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
    const text = existsSync(changelogPath(version)) ? readFileSync(changelogPath(version), 'utf8') : null;
    const {milestone, openIssues} = await milestoneOf(version);
    const result = readiness({version, base, changelogProblems: problems(version, text), milestone, openIssues});

    const inActions = !!process.env.GITHUB_ACTIONS;
    for (const e of result.errors) console.log(inActions ? `::error::${e}` : `✗ ${e}`);
    for (const w of result.warnings) console.log(inActions ? `::warning::${w}` : `! ${w}`);
    const summary = [`### Solar ${version} : prête pour la release ?`, '', ...result.lines, ''].join('\n');
    console.log(summary);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
    return result.errors.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    process.exitCode = await main(process.argv.slice(2));
}
