#!/usr/bin/env node
/**
 * Solar's version, one number for the whole project: the website, the services, the desktop app and
 * the iPhone app. This script changes it everywhere at once, and checks that nothing drifted.
 *
 *   node scripts/version.mjs patch     1.2.3 -> 1.2.4   fixes
 *   node scripts/version.mjs minor     1.2.3 -> 1.3.0   new features
 *   node scripts/version.mjs major     1.2.3 -> 2.0.0   big changes
 *   node scripts/version.mjs 1.4.0     an exact version
 *   node scripts/version.mjs --check   fails when a file holds another version (CI)
 *   node scripts/version.mjs --print   the current version
 *   node scripts/version.mjs --newer-than 1.2.3   warns (GitHub annotation) when not above it (PR to stable)
 *
 * Build numbers (iPhone app, desktop installer) are counted by the build services, not here.
 */

import {execSync} from 'node:child_process';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

/** The next version: patch, minor, major, or an exact one (never lower than the current one). */
export function nextVersion(current, wanted) {
    const parts = current.match(SEMVER);
    if (!parts) throw new Error(`current version "${current}" is not x.y.z`);
    const [major, minor, patch] = parts.slice(1).map(Number);
    if (wanted === 'patch') return `${major}.${minor}.${patch + 1}`;
    if (wanted === 'minor') return `${major}.${minor + 1}.0`;
    if (wanted === 'major') return `${major + 1}.0.0`;
    const exact = String(wanted).match(SEMVER);
    if (!exact) throw new Error(`"${wanted}": give patch, minor, major or x.y.z`);
    if (compareVersions(wanted, current) < 0) throw new Error(`${wanted} is lower than ${current}`);
    return wanted;
}

/** Negative, zero or positive, as a is lower than, equal to or higher than b (x.y.z). */
export function compareVersions(a, b) {
    const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
    for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
    return 0;
}

/** The first "version" of a JSON file (a package's own), in place: formatting kept. */
export const setJsonVersion = (text, version) => text.replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`);
export const getJsonVersion = (text) => text.match(/"version"\s*:\s*"([^"]*)"/)?.[1];

/** The [package] version of a Cargo.toml. */
export const setCargoTomlVersion = (text, version) => text.replace(/(\[package\][^[]*?\nversion\s*=\s*")[^"]*(")/, `$1${version}$2`);
export const getCargoTomlVersion = (text) => text.match(/\[package\][^[]*?\nversion\s*=\s*"([^"]*)"/)?.[1];

/** A package's entry in a Cargo.lock. */
export const setCargoLockVersion = (text, name, version) =>
    text.replace(new RegExp(`(name = "${name}"\\r?\\nversion = ")[^"]*(")`), `$1${version}$2`);
export const getCargoLockVersion = (text, name) => text.match(new RegExp(`name = "${name}"\\r?\\nversion = "([^"]*)"`))?.[1];

/** The iPhone app's version in app.json (expo.version). */
export const setExpoVersion = (text, version) => text.replace(/("expo"\s*:\s*\{[\s\S]*?"version"\s*:\s*")[^"]*(")/, `$1${version}$2`);
export const getExpoVersion = (text) => text.match(/"expo"\s*:\s*\{[\s\S]*?"version"\s*:\s*"([^"]*)"/)?.[1];

/** Every file holding the version, with how to read and write it there. */
const FILES = [
    ...['package.json', 'apps/api', 'apps/bot', 'apps/desktop', 'apps/mobile', 'apps/storage', 'apps/voice', 'apps/web', 'apps/ws']
        .map(p => ({path: p.endsWith('.json') ? p : `${p}/package.json`, get: getJsonVersion, set: setJsonVersion})),
    {path: 'apps/desktop/src-tauri/tauri.conf.json', get: getJsonVersion, set: setJsonVersion},
    {path: 'apps/desktop/src-tauri/Cargo.toml', get: getCargoTomlVersion, set: setCargoTomlVersion},
    {
        path: 'apps/desktop/src-tauri/Cargo.lock',
        get: t => getCargoLockVersion(t, 'solar-desktop'),
        set: (t, v) => setCargoLockVersion(t, 'solar-desktop', v),
    },
    {path: 'apps/mobile/app.json', get: getExpoVersion, set: setExpoVersion},
];

const read = (path) => readFileSync(join(ROOT, path), 'utf8');

function current() {
    return getJsonVersion(read('package.json'));
}

function check() {
    const expected = current();
    const wrong = FILES.filter(f => existsSync(join(ROOT, f.path)) && f.get(read(f.path)) !== expected)
        .map(f => `  ${f.path}: ${f.get(read(f.path)) ?? '(not found)'}`);
    if (wrong.length) {
        console.error(`Version ${expected} (package.json) differs in:\n${wrong.join('\n')}\nRun: node scripts/version.mjs ${expected}`);
        process.exit(1);
    }
    console.log(`Version ${expected} everywhere (${FILES.length} files).`);
}

/** A pull request to stable that forgot the version: a warning on the PR, never a failure. */
function newerThan(base) {
    const version = current();
    if (!SEMVER.test(base ?? '')) {
        console.log(`::warning title=Version::Version de stable illisible (${base ?? 'absente'}), comparaison impossible`);
        return;
    }
    if (compareVersions(version, base) > 0) {
        console.log(`Version ${version}, above stable's ${base}.`);
        return;
    }
    console.log(`::warning file=package.json,title=Version non incrémentée::La version est ${version}, comme sur stable (${base}) ou en dessous. Lancez npm run version:bump -- patch (ou minor, major) avant de fusionner.`);
}

function bump(wanted) {
    const version = nextVersion(current(), wanted);
    for (const f of FILES) {
        const file = join(ROOT, f.path);
        if (!existsSync(file)) continue;
        const before = readFileSync(file, 'utf8');
        const after = f.set(before, version);
        if (f.get(after) !== version) throw new Error(`${relative(ROOT, file)}: version not found`);
        if (after !== before) writeFileSync(file, after);
    }
    // The lockfiles name each workspace's version too
    execSync('npm install --package-lock-only --ignore-scripts --no-audit --no-fund', {cwd: ROOT, stdio: 'inherit'});
    execSync('npm install --package-lock-only --ignore-scripts --no-audit --no-fund', {cwd: join(ROOT, 'apps/mobile'), stdio: 'inherit'});
    console.log(version);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    const arg = process.argv[2];
    if (arg === '--check') check();
    else if (arg === '--print') console.log(current());
    else if (arg === '--newer-than') newerThan(process.argv[3]);
    else if (arg) bump(arg);
    else {
        console.error('Usage: node scripts/version.mjs patch|minor|major|x.y.z|--check|--print');
        process.exit(1);
    }
}
