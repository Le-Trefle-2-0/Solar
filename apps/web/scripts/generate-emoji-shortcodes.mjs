#!/usr/bin/env node
/**
 * Writes lib/emoji-shortcodes.json: ":name:" → emoji, for the chat (lib/emoji-shortcodes.ts), with
 * the names Slack and Discord use (emojibase's "iamcal" set), then GitHub's as extra aliases.
 * Run again after updating emojibase-data: node scripts/generate-emoji-shortcodes.mjs
 */
import {readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const read = file => JSON.parse(readFileSync(require.resolve(`emojibase-data/en/${file}`), 'utf8'));

// hexcode → the emoji as written (with its variation selector, so it shows as an emoji)
const unicodeOf = new Map();
for (const e of read('compact.json')) {
    unicodeOf.set(e.hexcode, e.unicode);
    for (const s of e.skins ?? []) unicodeOf.set(s.hexcode, s.unicode);
}

const shortcodes = {};
for (const set of ['shortcodes/iamcal.json', 'shortcodes/github.json']) {
    for (const [hexcode, names] of Object.entries(read(set))) {
        const unicode = unicodeOf.get(hexcode);
        if (!unicode) continue;
        for (const name of Array.isArray(names) ? names : [names]) {
            // The first set wins: Slack/Discord names before GitHub's
            if (!(name in shortcodes)) shortcodes[name] = unicode;
        }
    }
}

const sorted = Object.fromEntries(Object.entries(shortcodes).sort(([a], [b]) => a.localeCompare(b)));
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'emoji-shortcodes.json');
writeFileSync(out, JSON.stringify(sorted) + '\n');
console.log(`${Object.keys(sorted).length} shortcodes written to lib/emoji-shortcodes.json`);
