#!/usr/bin/env node
/**
 * The « Nouveautés » of each version, for the volunteers: changelog/<version>.md, written in
 * French for them (not the developers' commit list). Solar shows it once to each member after the
 * update (apps/web/components/whats-new), the release on GitHub starts with it, and a pull request
 * to stable is refused without it.
 *
 *   node scripts/changelog.mjs check [version]      fails when the file is missing, still the template, or malformed
 *   node scripts/changelog.mjs check-all            checks every file of changelog/ (pull requests to beta)
 *   node scripts/changelog.mjs template <version>   writes the template if there is no file yet
 *   node scripts/changelog.mjs notes [version]      the release notes on GitHub: the file without its title
 *
 * Without a version: the project's (package.json).
 *
 * The format:
 *
 *   # Solar 1.1.0
 *
 *   One or two sentences on this version.
 *
 *   ## Nouveautés
 *
 *   - **Rouvrir une permanence** : …
 *
 *   ## Corrections
 *
 *   - …
 */

import {existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const CHANGELOG_DIR = join(ROOT, 'changelog');
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

/** Left in the template until the text is written: a file that still holds it is not ready */
export const TODO_MARK = '<!-- À ÉCRIRE';

/** The sections a version may have, in this order */
export const SECTIONS = ['Nouveautés', 'Améliorations', 'Corrections'];

export const changelogPath = (version) => join(CHANGELOG_DIR, `${version}.md`);

export function template(version) {
    return `# Solar ${version}

${TODO_MARK} : une ou deux phrases sur cette version, pour les bénévoles. Retirez ce commentaire une fois le texte écrit. -->

## Nouveautés

- **Nom de la fonction** : ce qu'elle permet, en une phrase, avec les mots des bénévoles.

## Corrections

- Ce qui ne marchait pas et marche maintenant.
`;
}

/**
 * What is wrong with a version's text, if anything: each problem in words for the person who
 * writes it. An empty list: ready.
 */
export function problems(version, text) {
    const found = [];
    if (text === null || text === undefined) return [`changelog/${version}.md n'existe pas : écrivez les nouveautés de la ${version} (node scripts/changelog.mjs template ${version} pour partir du modèle).`];
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    const title = lines.find(l => l.trim());
    if (title?.trim() !== `# Solar ${version}`) found.push(`La première ligne doit être « # Solar ${version} ».`);
    if (text.includes(TODO_MARK)) found.push('Le modèle n\'est pas rempli : le commentaire « À ÉCRIRE » est encore là.');
    if (text.includes('Nom de la fonction') || text.includes('Ce qui ne marchait pas et marche maintenant')) found.push('Des lignes du modèle sont encore là.');
    const headings = lines.filter(l => /^##\s/.test(l)).map(l => l.replace(/^##\s+/, '').trim());
    const unknown = headings.filter(h => !SECTIONS.includes(h));
    if (unknown.length) found.push(`Sections inconnues : ${unknown.map(h => `« ${h} »`).join(', ')} (seulement ${SECTIONS.map(s => `« ${s} »`).join(', ')}).`);
    if (!lines.some(l => /^\s*[-*]\s+\S/.test(l))) found.push('Aucune nouveauté listée (une ligne « - … » au moins).');
    if (lines.some(l => /^#\s/.test(l) && l !== title)) found.push('Un seul titre « # » : les parties sont des « ## ».');
    return found;
}

/** The text without its title: what the release on GitHub starts with */
export function releaseNotes(text) {
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    const start = lines.findIndex(l => /^#\s/.test(l));
    return `${lines.slice(start + 1).join('\n').trim()}\n`;
}

const read = (version) => existsSync(changelogPath(version)) ? readFileSync(changelogPath(version), 'utf8') : null;

const projectVersion = () => JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;

/** GitHub's annotation when in a workflow, a plain line otherwise */
const report = (level, file, message) => console.log(process.env.GITHUB_ACTIONS ? `::${level} file=${file}::${message}` : `${level === 'error' ? '✗' : '!'} ${file} : ${message}`);

function main(argv) {
    const [command, given] = argv;
    const version = given ?? projectVersion();
    if (command !== 'check-all' && !SEMVER.test(version)) {
        console.error(`« ${version} » n'est pas une version x.y.z`);
        return 2;
    }
    switch (command) {
        case 'check': {
            const found = problems(version, read(version));
            for (const p of found) report('error', `changelog/${version}.md`, p);
            if (!found.length) console.log(`changelog/${version}.md est prêt.`);
            return found.length ? 1 : 0;
        }
        case 'check-all': {
            if (!existsSync(CHANGELOG_DIR)) return 0;
            let failed = 0;
            for (const name of readdirSync(CHANGELOG_DIR).filter(n => n.endsWith('.md'))) {
                const v = name.slice(0, -3);
                if (!SEMVER.test(v)) {
                    report('error', `changelog/${name}`, 'Le nom doit être la version : 1.1.0.md');
                    failed++;
                    continue;
                }
                // A template not filled yet is allowed before the pull request to stable
                const found = problems(v, read(v)).filter(p => !p.includes('À ÉCRIRE') && !p.includes('lignes du modèle'));
                for (const p of found) report('error', `changelog/${name}`, p);
                failed += found.length;
            }
            return failed ? 1 : 0;
        }
        case 'template': {
            if (read(version) !== null) {
                console.log(`changelog/${version}.md existe déjà.`);
                return 0;
            }
            mkdirSync(CHANGELOG_DIR, {recursive: true});
            writeFileSync(changelogPath(version), template(version));
            console.log(`changelog/${version}.md créé : à écrire avant la pull request vers stable.`);
            return 0;
        }
        case 'notes': {
            const text = read(version);
            if (text === null) return 0;
            process.stdout.write(releaseNotes(text));
            return 0;
        }
        default:
            console.error('Usage : node scripts/changelog.mjs check [version] | check-all | template <version> | notes [version]');
            return 2;
    }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    process.exitCode = main(process.argv.slice(2));
}
