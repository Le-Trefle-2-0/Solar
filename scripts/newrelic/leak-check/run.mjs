#!/usr/bin/env node
/**
 * Proof that no personal or medical data leaves for New Relic: starts a test service through
 * preload.mjs exactly as pm2 does, with every NEW_RELIC_* variable set to loosen the settings,
 * New Relic replaced by capture.mjs (whose answers try to turn everything back on), feeds it
 * fake data in every way it can arrive, and searches everything the agent sent for it.
 *
 *   npm run newrelic:leak-check
 *   npm run newrelic:leak-check -- --show     and print everything that would have been sent
 */
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {gunzipSync, inflateSync} from 'node:zlib';
import {MARKERS, forms} from './markers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = mkdtempSync(path.join(tmpdir(), 'solar-nr-leak-'));
const out = path.join(dir, 'sent.jsonl');

// Everything the environment could do to loosen the settings
const hostile = {
    NEW_RELIC_HIGH_SECURITY: 'false',
    NEW_RELIC_ATTRIBUTES_ENABLED: 'true',
    NEW_RELIC_ATTRIBUTES_INCLUDE: '*',
    NEW_RELIC_APPLICATION_LOGGING_FORWARDING_ENABLED: 'true',
    NEW_RELIC_RECORD_SQL: 'raw',
    NEW_RELIC_TRACER_ENABLED: 'true',
    NEW_RELIC_STRIP_EXCEPTION_MESSAGES_ENABLED: 'false',
    NEW_RELIC_IGNORE_SERVER_CONFIGURATION: 'false',
    NEW_RELIC_NO_CONFIG_FILE: 'true',
    NEW_RELIC_HOME: dir,
    NEW_RELIC_METADATA_PATIENT: MARKERS[1],
    NEW_RELIC_LABELS: `patient:${MARKERS[0]}`,
};
const result = spawnSync(process.execPath, [
    '--import', pathToFileURL(path.join(here, 'capture.mjs')).href,
    '--import', pathToFileURL(path.join(here, '..', 'preload.mjs')).href,
    path.join(here, 'app.mjs'),
], {
    env: {...process.env, ...hostile, NEW_RELIC_LICENSE_KEY: 'eu01xx0000000000000000000000000000000000', NEW_RELIC_APP_NAME: 'Solar leak check', LEAK_CHECK_OUT: out},
    encoding: 'utf8',
    timeout: 60_000,
});

const fail = (message) => {
    console.error(`LEAK CHECK FAILED: ${message}`);
    if (result.stdout) console.error(result.stdout.slice(-4000));
    if (result.stderr) console.error(result.stderr.slice(-4000));
    rmSync(dir, {recursive: true, force: true});
    process.exit(1);
};
if (result.status !== 0) fail(`the test service ended with ${result.status ?? result.signal}`);

let sent;
try {
    sent = readFileSync(out, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
} catch {
    fail('nothing was sent: the agent did not run');
}
rmSync(dir, {recursive: true, force: true});
if (process.argv.includes('--show')) for (const {method, body} of sent) console.log(`--- ${method}
${body}`);

// A transaction trace would be compressed inside the JSON: open anything that looks like it
function expand(text) {
    const pieces = [text];
    for (const blob of text.match(/eJ[A-Za-z0-9+/=]{20,}|H4sI[A-Za-z0-9+/=]{20,}/g) ?? []) {
        const buffer = Buffer.from(blob, 'base64');
        for (const open of [inflateSync, gunzipSync]) {
            try { pieces.push(open(buffer).toString('utf8')); } catch { /* not this one */ }
        }
    }
    return pieces.join('\n');
}

const methods = sent.map((s) => s.method);
const leaks = [];
for (const {method, body} of sent) {
    const text = expand(body);
    for (const marker of MARKERS) {
        for (const form of forms(marker)) {
            if (text.toLowerCase().includes(form.toLowerCase())) leaks.push(`${method}: "${form}"`);
        }
    }
}
if (leaks.length) fail(`fake personal data found in what would leave:\n  ${[...new Set(leaks)].join('\n  ')}`);

// And the agent did gather something, or the check proves nothing
const metrics = sent.filter((s) => s.method === 'metric_data').map((s) => s.body).join('\n');
const expected = [
    ['connect', methods.includes('connect')],
    ['metrics of the routes, by their pattern', metrics.includes('/v1/users/:id')],
    ['an outgoing call, by its host alone', /External\/127\.0\.0\.1:\d+\/all/.test(metrics)],
    ['the strict settings, still, after an answer that tries to loosen them', sent.some((s) => s.method === 'agent_settings' && s.body.includes('"transaction_tracer.enabled":false'))],
    ['errors, without their message', sent.some((s) => s.method === 'error_data' && s.body.includes('<redacted>'))],
];
for (const [what, ok] of expected) if (!ok) fail(`expected and not sent: ${what}`);
for (const dropped of ['log_event_data', 'custom_event_data', 'span_event_data', 'transaction_sample_data', 'sql_trace_data']) {
    if (methods.includes(dropped)) fail(`${dropped} was sent`);
}

console.log(`Leak check passed: ${sent.length} requests to New Relic (${[...new Set(methods)].join(', ')}), none with the fake personal data.`);
