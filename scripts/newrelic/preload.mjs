/**
 * Starts New Relic in a Solar service, before the service's own code: node --import <this file>.
 * pm2 does it in production (scripts/deploy/ecosystem.config.cjs); nothing loads it in dev.
 *
 * Without NEW_RELIC_LICENSE_KEY (in the environment or the .env) it does nothing. Otherwise:
 * 1. every NEW_RELIC_* variable but the licence key and the name is removed, and the agent
 *    reads this folder's newrelic.cjs and nothing else;
 * 2. the agent's settings are built and checked (guard.cjs): on any difference, or any error
 *    here, the agent is not started and the service runs without it;
 * 3. guard.cjs's filters are put on New Relic's answers and in front of the agent's only way
 *    out (each send checks the settings again and drops what isn't allowed), then the agent starts.
 * It never stops the service: monitoring is not worth an outage.
 */
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const say = (message) => console.warn(`[newrelic] ${message}`);

function nodeIsSupported() {
    const [major, minor] = process.versions.node.split('.').map(Number);
    return major > 22 || (major === 22 && minor >= 16);
}

// The services read the .env themselves, after this file: the licence key is taken from it here
function readLicenseKey() {
    if (process.env.NEW_RELIC_LICENSE_KEY) return;
    try {
        const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.env');
        const key = require('dotenv').parse(readFileSync(file)).NEW_RELIC_LICENSE_KEY;
        if (key) process.env.NEW_RELIC_LICENSE_KEY = key;
    } catch {
        // No .env: no monitoring
    }
}

async function start() {
    readLicenseKey();
    if (!process.env.NEW_RELIC_LICENSE_KEY) return;
    if (!nodeIsSupported()) {
        say(`Node ${process.versions.node} is too old for the agent (22.16 or later): not started`);
        return;
    }
    const guard = require('./guard.cjs');
    const removed = guard.lockEnvironment(process.env);
    if (removed.length) say(`ignored: ${removed.join(', ')}`);

    const newrelicDir = path.dirname(require.resolve('newrelic/package.json'));
    const config = require(path.join(newrelicDir, 'lib', 'config')).getOrCreateInstance();
    const wrong = guard.checkSettings(config);
    if (wrong.length) {
        say(`settings that could let personal data out, agent not started:\n  ${wrong.join('\n  ')}`);
        return;
    }
    // High Security Mode turns query recording to "obfuscated"; nothing records them (no
    // trace, no slow query) but none is kept at all
    config.transaction_tracer.record_sql = 'off';

    const RemoteMethod = guard.installGuard(newrelicDir, config);
    if (!RemoteMethod.prototype.invoke.solarGuard || !config.onConnect.name.startsWith('filtered')) {
        say('the outgoing filter could not be installed, agent not started');
        return;
    }
    await import('newrelic/esm-loader.mjs');
    const api = require('newrelic');
    // The agent loaded from another copy of the package would not go through the filter
    if (require.cache[path.join(newrelicDir, 'index.js')]?.exports !== api) {
        say('the agent did not load from the checked copy');
    }
}

try {
    await start();
} catch (error) {
    say(`not started: ${error?.message ?? error}`);
}
