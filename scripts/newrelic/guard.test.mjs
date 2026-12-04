import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readdirSync, readFileSync, statSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const guard = require('./guard.cjs');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');

test('only the licence key and the name stay among the NEW_RELIC_* variables', () => {
    const env = {NEW_RELIC_LICENSE_KEY: 'k', NEW_RELIC_APP_NAME: 'n', NEW_RELIC_ATTRIBUTES_ENABLED: 'true', new_relic_high_security: 'false', NEW_RELIC_HOME: '/tmp', PATH: 'p'};
    const removed = guard.lockEnvironment(env);
    assert.deepEqual(removed.sort(), ['NEW_RELIC_ATTRIBUTES_ENABLED', 'NEW_RELIC_HOME', 'new_relic_high_security']);
    assert.deepEqual(env, {NEW_RELIC_LICENSE_KEY: 'k', NEW_RELIC_APP_NAME: 'n', PATH: 'p', NEW_RELIC_HOME: guard.CONFIG_HOME});
});

test("the agent's settings built from newrelic.cjs are the strict ones, a loosened one is caught", () => {
    const saved = {...process.env};
    try {
        guard.lockEnvironment(process.env);
        const Config = require('newrelic/lib/config');
        const config = Config.initialize();
        assert.deepEqual(guard.checkSettings(config), []);
        config.attributes.enabled = true;
        config.url_obfuscation.regex.pattern = '^/v1';
        const wrong = guard.checkSettings(config).join('\n');
        assert.match(wrong, /attributes\.enabled/);
        assert.match(wrong, /paths are not hidden/);
    } finally {
        for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
        Object.assign(process.env, saved);
    }
});

test('names keep the code and lose what could be about someone', () => {
    assert.equal(guard.scrubName('WebTransaction/WebFrameworkUri/Fastify/GET//v1/users/:id'), 'WebTransaction/WebFrameworkUri/Fastify/GET//v1/users/:id');
    assert.equal(guard.scrubName('External/localhost:3001/all'), 'External/localhost:3001/all');
    assert.equal(guard.scrubName('Nodejs/Version/22'), 'Nodejs/Version/22');
    assert.equal(guard.scrubName('WebTransaction/Uri/user/jeanne.d@example.fr/0611223344'), 'WebTransaction/Uri/user/*/*');
    assert.equal(guard.scrubName('x/clx9a8b7c6d5e4f3g2h1i0j/123e4567-e89b-12d3-a456-426614174000'), 'x/*/*');
    assert.equal(guard.scrubName('x/Jeanne%20Dupont?email=a'), 'x/Jeanne*Dupont');
});

test('only the kinds of data Solar sends leave, the others are dropped', () => {
    for (const method of ['log_event_data', 'custom_event_data', 'span_event_data', 'transaction_sample_data', 'sql_trace_data', 'profile_data', 'whatever']) {
        assert.equal(guard.scrubPayload(method, ['run', []]), null, method);
    }
    assert.deepEqual(guard.scrubPayload('shutdown', null), []);
});

test('an error leaves with its class and its code lines, never its message or attributes', () => {
    const stack = ['Error: Invalid `prisma.note.create()`', '', '{ data: { text: "secret" } }', '    at create (/srv/apps/api/dist/notes.js:12:3)', 'caused by: Error: 0611223344'];
    const [, [[, name, message, type, params]]] = guard.scrubPayload('error_data', ['run', [[1, 'WebTransaction/x/0611223344', 'secret', 'PrismaClientKnownRequestError', {stack_trace: stack, userAttributes: {a: 'secret'}, agentAttributes: {'error.cause': 'secret'}, intrinsics: {totalTime: 1, 'request.uri': '/secret'}}]]]);
    assert.equal(name, 'WebTransaction/x/*');
    assert.equal(message, '<redacted>');
    assert.equal(type, 'PrismaClientKnownRequestError');
    assert.deepEqual(params, {stack_trace: ['PrismaClientKnownRequestError: <redacted>', '    at create (/srv/apps/api/dist/notes.js:12:3)'], intrinsics: {totalTime: 1}, userAttributes: {}, agentAttributes: {}});
    const http = guard.scrubPayload('error_data', ['run', [[1, 'n', 'HttpError 500', 'Error', {}]]]);
    assert.equal(http[1][0][2], 'HttpError 500');
});

test('events keep numbers and known names, without attributes', () => {
    const [, sampling, [[intrinsics, user, agent]]] = guard.scrubPayload('analytic_event_data', ['run', {events_seen: 1}, [[
        {type: 'Transaction', name: 'WebTransaction/x/:id', duration: 0.1, error: false, guid: '104ca2dcd5b6c6d2', 'request.uri': '/v1/users/jeanne', other: 'secret'},
        {diagnostic: 'secret'},
        {'request.headers.userAgent': 'secret'},
    ]]]);
    assert.deepEqual(sampling, {events_seen: 1});
    assert.deepEqual(intrinsics, {type: 'Transaction', name: 'WebTransaction/x/:id', duration: 0.1, error: false, guid: '104ca2dcd5b6c6d2'});
    assert.deepEqual([user, agent], [{}, {}]);
    const [, , [[error]]] = guard.scrubPayload('error_event_data', ['run', {}, [[{'error.class': 'Error', 'error.message': 'Jeanne', transactionName: 'WebTransaction/x', guid: 'not-an-id'}, {}, {}]]]);
    assert.deepEqual(error, {'error.class': 'Error', 'error.message': '<redacted>', transactionName: 'WebTransaction/x'});
});

test('metrics: names scrubbed, custom ones dropped', () => {
    const [, , , metrics] = guard.scrubPayload('metric_data', ['run', 1, 2, [[{name: 'External/discord.com/all'}, [1]], [{name: 'Custom/Jeanne'}, [1]], [{name: 'Datastore/x', scope: 'WebTransaction/u/0611223344'}, [2]]]]);
    assert.deepEqual(metrics, [[{name: 'External/discord.com/all'}, [1]], [{name: 'Datastore/x', scope: 'WebTransaction/u/*'}, [2]]]);
});

test("New Relic's answer to the connection only sets the run and its ids", () => {
    assert.deepEqual(
        guard.filterServerSettings({agent_run_id: 'r', high_security: true, agent_config: {'attributes.enabled': true}, 'transaction_tracer.enabled': true, collect_traces: true, apdex_t: 0.5}),
        {agent_run_id: 'r', high_security: true, apdex_t: 0.5},
    );
});

function sourceFiles(dir, found = []) {
    for (const name of readdirSync(dir)) {
        if (['node_modules', '.next', 'dist', 'build', '.expo', 'ios', 'android', 'target', 'gen'].includes(name)) continue;
        const file = path.join(dir, name);
        if (statSync(file).isDirectory()) sourceFiles(file, found);
        else if (/\.(ts|tsx|js|mjs|cjs)$/.test(name)) found.push(file);
    }
    return found;
}

test("Solar's code never calls New Relic's API (a name or an attribute set by hand could hold anything)", () => {
    const callers = sourceFiles(path.join(root, 'apps')).filter((file) => /(from\s+|require\(|import\()\s*['"]newrelic['"/]/.test(readFileSync(file, 'utf8')));
    assert.deepEqual(callers.map((file) => path.relative(root, file)), []);
});

test('the leak check passes: no fake personal data in what would leave', () => {
    const result = spawnSync(process.execPath, [path.join(here, 'leak-check', 'run.mjs')], {encoding: 'utf8', timeout: 90_000});
    assert.equal(result.status, 0, `${result.stderr.slice(-3000)}`);
    assert.match(result.stdout, /Leak check passed/);
});
