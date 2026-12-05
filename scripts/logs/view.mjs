#!/usr/bin/env node
/**
 * Reads a log as people do: the API's JSON lines become "date time LEVEL message {details}".
 *
 *   npm run logs -- logs/dev/api.log                 a file (several files: one after the other)
 *   pm2 logs solar-api --raw | node scripts/logs/view.mjs   on the server, live
 *   npm run logs -- --level warn logs/start/all.log  warnings and errors only
 */
import {createReadStream} from 'node:fs';
import readline from 'node:readline';
import {fileLine, levelNumber, parseLine, writtenLevel} from './format.mjs';

const args = process.argv.slice(2);
const at = args.indexOf('--level');
const min = at === -1 ? 0 : levelNumber(args[at + 1]);
if (at !== -1 && !min) {
    console.error('--level: trace, debug, info, warn, error or fatal');
    process.exit(2);
}
const files = args.filter((_, i) => i !== at && i !== at + 1);

async function read(input) {
    for await (const raw of readline.createInterface({input, crlfDelay: Infinity})) {
        const parsed = parseLine(raw);
        if (parsed.level) {
            if (levelNumber(parsed.level) >= min) process.stdout.write(fileLine(parsed) + '\n');
            continue;
        }
        // Not JSON: a line already written by run-all.mjs ("<date> WARN  …") or a plain one,
        // shown as it is; without a level, only when no --level is asked for
        const written = writtenLevel(parsed.text);
        if (levelNumber(written) >= min) process.stdout.write(parsed.text + '\n');
    }
}

if (files.length) for (const file of files) await read(createReadStream(file));
else await read(process.stdin);
