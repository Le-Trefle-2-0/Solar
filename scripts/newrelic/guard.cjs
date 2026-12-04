'use strict';
/**
 * What may leave Solar for New Relic, checked in three places by preload.mjs:
 *
 * 1. lockEnvironment: only the licence key and the application's name stay among the NEW_RELIC_*
 *    variables, and NEW_RELIC_HOME points at this folder's newrelic.cjs.
 * 2. checkSettings: the agent's settings, once built, must be exactly those of REQUIRED_SETTINGS;
 *    on any difference the agent is not started at all.
 * 3. filterServerSettings: New Relic's answer to the connection may change settings even when
 *    the server's configuration is ignored; only what identifies the run is kept.
 * 4. scrubPayload: every payload, on its way to New Relic, goes through an allowlist. Kinds of
 *    data that Solar does not send are dropped; what stays keeps numbers and code names only:
 *    no error message, no attribute, and names cleared of anything that looks like an id, an
 *    e-mail address, a number or a token.
 *
 * No personal or medical data may leave Solar (CLAUDE.md, the privacy rule): when in doubt,
 * this file drops.
 */
const path = require('node:path');

const CONFIG_HOME = __dirname;
const KEPT_VARIABLES = new Set(['NEW_RELIC_LICENSE_KEY', 'NEW_RELIC_APP_NAME']);

/** Removes every NEW_RELIC_* variable but the kept ones; returns the names removed. */
function lockEnvironment(env = process.env) {
    const removed = [];
    for (const key of Object.keys(env)) {
        if (key.toUpperCase().startsWith('NEW_RELIC_') && !KEPT_VARIABLES.has(key)) {
            removed.push(key);
            delete env[key];
        }
    }
    env.NEW_RELIC_HOME = CONFIG_HOME;
    return removed;
}

/** Each setting that must hold once the agent's configuration is built. */
const REQUIRED_SETTINGS = {
    'high_security': true,
    'ignore_server_configuration': true,
    'allow_all_headers': false,
    'attributes.enabled': false,
    'transaction_events.attributes.enabled': false,
    'error_collector.attributes.enabled': false,
    'browser_monitoring.enable': false,
    'browser_monitoring.attributes.enabled': false,
    'span_events.enabled': false,
    'span_events.attributes.enabled': false,
    'transaction_segments.attributes.enabled': false,
    'strip_exception_messages.enabled': true,
    'transaction_tracer.enabled': false,
    'slow_sql.enabled': false,
    'distributed_tracing.enabled': false,
    'datastore_tracer.instance_reporting.enabled': false,
    'datastore_tracer.database_name_reporting.enabled': false,
    'url_obfuscation.enabled': true,
    'url_obfuscation.regex.pattern': /^\^\/\.\*\$$/,
    'url_obfuscation.regex.replacement': '/*',
    'application_logging.enabled': false,
    'application_logging.forwarding.enabled': false,
    'custom_insights_events.enabled': false,
    'ai_monitoring.enabled': false,
    'profiling.enabled': false,
    'security.agent.enabled': false,
    'opentelemetry.enabled': false,
    'serverless_mode.enabled': false,
    'audit_log.enabled': false,
};

function read(object, dotted) {
    return dotted.split('.').reduce((value, key) => (value == null ? undefined : value[key]), object);
}

/** The settings that differ from REQUIRED_SETTINGS, as "path: found (expected)". */
function checkSettings(config) {
    const wrong = [];
    for (const [key, expected] of Object.entries(REQUIRED_SETTINGS)) {
        const found = read(config, key);
        const matches = expected instanceof RegExp ? String(found).match(expected) : found === expected;
        if (!matches) wrong.push(`${key}: ${JSON.stringify(String(found))} (expected ${expected})`);
    }
    // The pattern, as the agent will use it, must turn any path into /*
    const regex = read(config, 'url_obfuscation.regex') || {};
    try {
        const sample = '/api/webhooks/123456/secret-token?email=a@b.c';
        if (sample.replace(new RegExp(regex.pattern, regex.flags || ''), regex.replacement) !== '/*') {
            wrong.push('url_obfuscation.regex: paths are not hidden');
        }
    } catch {
        wrong.push('url_obfuscation.regex: invalid');
    }
    return wrong;
}

// What could be a person's data inside a name: an e-mail address, a phone number or any run of
// digits, a UUID, a database id (cuid) or a token (a long word with digits), something URL-encoded
const SENSITIVE_IN_NAMES = [
    /[^\s/@]+@[^\s/@]+/g,
    /%[0-9a-f]{2}/gi,
    /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
    /[A-Za-z0-9_-]*\d[A-Za-z0-9_-]*/g,
];
// Words with digits that are code, not data: versions and the like are kept as they are
const CODE_WORDS = /^(v\d{1,2}|\d{3}|[A-Za-z]+\d{1,2}|\d{1,2}(\.\d+)*)$/;

/** A metric, transaction or class name, without what may identify someone. */
function scrubName(name) {
    if (typeof name !== 'string') return name;
    let out = name;
    for (const pattern of SENSITIVE_IN_NAMES.slice(0, 3)) out = out.replace(pattern, '*');
    // A port after a host (localhost:3001) is kept: it says which service was called
    out = out.replace(SENSITIVE_IN_NAMES[3], (word, at, all) => (CODE_WORDS.test(word) || (all[at - 1] === ':' && /^\d{2,5}$/.test(word)) ? word : '*'));
    // A query string never belongs in a name
    out = out.replace(/\?.*$/, '');
    return out.length > 255 ? out.slice(0, 255) : out;
}

const REDACTED = '<redacted>';
const HTTP_ERROR = /^HttpError \d{3}$/;

// The agent's own random ids (of a transaction, a trace), kept as they are when they look like one
const AGENT_IDS = new Set(['guid', 'traceId', 'spanId', 'parentId', 'parentSpanId', 'nr.transactionGuid']);
const AGENT_ID = /^[0-9a-f]{16,32}$/;

/** The intrinsics of an event: numbers and booleans as they are, text only for known keys. */
function scrubIntrinsics(intrinsics, textKeys) {
    const out = {};
    for (const [key, value] of Object.entries(intrinsics || {})) {
        if (typeof value === 'number' || typeof value === 'boolean') out[key] = value;
        else if (typeof value !== 'string' || !textKeys.has(key)) continue;
        else if (AGENT_IDS.has(key)) { if (AGENT_ID.test(value)) out[key] = value; }
        else if (key === 'error.message') out[key] = HTTP_ERROR.test(value) ? value : REDACTED;
        else out[key] = scrubName(value);
    }
    return out;
}

const TRANSACTION_TEXT = new Set(['type', 'name', 'nr.apdexPerfZone', 'guid', 'traceId', 'parentSpanId', 'parentId']);
const ERROR_TEXT = new Set(['type', 'error.class', 'error.message', 'transactionName', 'nr.transactionGuid', 'guid', 'traceId', 'spanId']);

/** An error's stack: its class, then only the "at …" lines (the code's own paths). */
function scrubStack(stack, type) {
    if (!Array.isArray(stack)) return [];
    return [`${scrubName(type) || 'Error'}: ${REDACTED}`, ...stack.filter((line) => typeof line === 'string' && /^\s+at [^\n]{1,500}$/.test(line))];
}

function scrubMetrics(metrics) {
    // Custom metrics (newrelic.recordMetric) are named by code that Solar doesn't have: dropped
    return (Array.isArray(metrics) ? metrics : []).filter(([spec]) => !String(spec && spec.name).startsWith('Custom/')).map(([spec, values]) => [
        {name: scrubName(spec && spec.name), ...(spec && spec.scope ? {scope: scrubName(spec.scope)} : {})},
        values,
    ]);
}

/** The kinds of data Solar sends; any other is dropped (logs, custom events, traces, spans…). */
const SCRUBBERS = {
    preconnect: (payload) => payload,
    connect: (payload) => payload,
    agent_settings: (payload) => payload,
    update_loaded_modules: (payload) => payload,
    shutdown: (payload) => payload,
    // [runId, start, end, [[{name, scope}, values], …]]
    metric_data: ([runId, start, end, metrics]) => [runId, start, end, scrubMetrics(metrics)],
    // [runId, {reservoir_size, events_seen}, [[intrinsics, user, agent], …]]
    analytic_event_data: ([runId, sampling, events]) => [runId, sampling, (events || []).map(([intrinsics]) => [scrubIntrinsics(intrinsics, TRANSACTION_TEXT), {}, {}])],
    error_event_data: ([runId, sampling, events]) => [runId, sampling, (events || []).map(([intrinsics]) => [scrubIntrinsics(intrinsics, ERROR_TEXT), {}, {}])],
    // [runId, [[timestamp, transactionName, message, type, {stack_trace, intrinsics, …}], …]]
    error_data: ([runId, errors]) => [runId, (errors || []).map(([timestamp, name, message, type, params]) => [
        timestamp,
        scrubName(name),
        HTTP_ERROR.test(message) ? message : REDACTED,
        scrubName(type),
        {
            stack_trace: scrubStack(params && params.stack_trace, type),
            intrinsics: scrubIntrinsics(params && params.intrinsics, ERROR_TEXT),
            userAttributes: {},
            agentAttributes: {},
        },
    ])],
};

/** What New Relic's answer to the connection may set: the run, its ids and its harvest limits. */
const SERVER_KEYS = new Set([
    'agent_run_id', 'high_security', 'request_headers_map', 'messages', 'account_id', 'application_id',
    'primary_application_id', 'trusted_account_key', 'encoding_key', 'entity_guid', 'product_level',
    'max_payload_size_in_bytes', 'event_harvest_config', 'sampling_target', 'sampling_target_period_in_seconds',
    'apdex_t', 'collect_errors', 'collect_error_events', 'collect_analytics_events',
]);

function filterServerSettings(json) {
    const out = {};
    for (const [key, value] of Object.entries(json || {})) if (SERVER_KEYS.has(key)) out[key] = value;
    return out;
}

/**
 * The payload as it may leave for `method`, or null when it must not leave at all.
 * Works on a plain copy (as it would be serialized): the agent's own data stays untouched.
 */
function scrubPayload(method, payload) {
    const scrub = SCRUBBERS[method];
    if (!scrub) return null;
    // The agent sends nothing as an empty list (shutdown)
    if (payload == null) return [];
    let plain;
    try {
        plain = JSON.parse(JSON.stringify(payload, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
    } catch {
        return null;
    }
    try {
        return scrub(plain);
    } catch {
        return null;
    }
}

/**
 * Puts scrubPayload in front of every call to New Relic. RemoteMethod is the agent's only way
 * out (lib/collector/remote-method.js): a dropped payload is answered as accepted, so the agent
 * discards it instead of trying again.
 */
function installGuard(newrelicDir, config) {
    // Applied to the answer of each connection (agent.reconfigure), before anything else reads it
    const onConnect = config.onConnect;
    config.onConnect = function filteredOnConnect(json, parsingAgentConfig) {
        return parsingAgentConfig === true ? undefined : onConnect.call(this, filterServerSettings(json), false);
    };

    const RemoteMethod = require(path.join(newrelicDir, 'lib', 'collector', 'remote-method.js'));
    const invoke = RemoteMethod.prototype.invoke;
    if (invoke.solarGuard) return RemoteMethod;
    let warned = false;
    function guardedInvoke(payload, nrHeaders, callback) {
        const done = typeof nrHeaders === 'function' ? nrHeaders : callback;
        // Nothing but the connection itself leaves unless the settings are still the strict ones
        const wrong = this.name === 'preconnect' || this.name === 'connect' ? [] : checkSettings(this._config);
        if (wrong.length && !warned) {
            warned = true;
            console.warn(`[newrelic] settings changed since the start, nothing more is sent: ${wrong.join(', ')}`);
        }
        const scrubbed = wrong.length ? null : scrubPayload(this.name, payload);
        if (scrubbed === null) {
            setImmediate(done, null, {status: 202, payload: null});
            return;
        }
        return invoke.call(this, scrubbed, nrHeaders, callback);
    }
    guardedInvoke.solarGuard = true;
    RemoteMethod.prototype.invoke = guardedInvoke;
    return RemoteMethod;
}

module.exports = {CONFIG_HOME, KEPT_VARIABLES, REQUIRED_SETTINGS, lockEnvironment, checkSettings, filterServerSettings, scrubName, scrubPayload, installGuard};
