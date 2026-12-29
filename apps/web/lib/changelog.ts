/**
 * The « Nouveautés » of each version (changelog/<version>.md at the project's root, checked by
 * scripts/changelog.mjs): shown once to each member after an update (components/whats-new.tsx),
 * and all of them in /app/nouveautes. Read on the server, from the files deployed with the code.
 */

import {existsSync, readdirSync, readFileSync} from "node:fs";
import {join, resolve} from "node:path";
import {compareVersions, isVersion} from "@/lib/versions";

export interface Changelog {
    version: string;
    /** The text without its « # Solar x.y.z » title (Markdown) */
    markdown: string;
}

/** The text without its title; null when it is still the template (« À ÉCRIRE ») */
export function parseChangelog(version: string, text: string): Changelog | null {
    if (text.includes("<!-- À ÉCRIRE")) return null;
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    const title = lines.findIndex(l => /^#\s/.test(l));
    const markdown = lines.slice(title + 1).join("\n").trim();
    return markdown ? {version, markdown} : null;
}

/** The versions a member has not seen yet: after the one they saw, up to the one in service, newest first */
export function unseenVersions(all: string[], seen: string, current: string): string[] {
    return all
        .filter(v => compareVersions(v, seen) > 0 && compareVersions(v, current) <= 0)
        .sort((a, b) => compareVersions(b, a));
}

/** changelog/ next to the code: the site runs from apps/web, the scripts from the root */
function changelogDir(): string | null {
    for (const dir of [join(process.cwd(), "changelog"), resolve(process.cwd(), "..", "..", "changelog"), resolve(process.cwd(), "..", "changelog")]) {
        if (existsSync(dir)) return dir;
    }
    return null;
}

/** Every version that has a text, newest first */
export function changelogVersions(): string[] {
    const dir = changelogDir();
    if (!dir) return [];
    return readdirSync(dir)
        .filter(n => n.endsWith(".md") && isVersion(n.slice(0, -3)))
        .map(n => n.slice(0, -3))
        .sort((a, b) => compareVersions(b, a));
}

/** The latest version in service that has a text; one written ahead for the next version waits for it */
export function latestChangelog(current: string | null): Changelog | null {
    for (const v of changelogVersions()) {
        if (current && compareVersions(v, current) > 0) continue;
        const changelog = readChangelog(v);
        if (changelog) return changelog;
    }
    return null;
}

/** The names of what is new, in bold at the start of each line (at most `max`) */
export function changelogHighlights(markdown: string, max: number): string[] {
    return [...markdown.matchAll(/^-\s+\*\*(.+?)\*\*/gm)].map(m => m[1].trim()).slice(0, max);
}

export function readChangelog(version: string): Changelog | null {
    if (!isVersion(version)) return null;
    const dir = changelogDir();
    const file = dir && join(dir, `${version}.md`);
    if (!file || !existsSync(file)) return null;
    return parseChangelog(version, readFileSync(file, "utf8"));
}
