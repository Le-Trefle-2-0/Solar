'use strict';
/**
 * New Relic's configuration for every Solar service: what leaves is numbers and names of code,
 * never what the people who use Solar write or are (no personal or medical data, nothing typed).
 *
 * Loaded only through scripts/newrelic/preload.mjs, which removes every other NEW_RELIC_*
 * variable first (so nothing in the environment can loosen it), checks the resulting settings
 * against guard.cjs's list and refuses to start the agent on any difference. guard.cjs then
 * checks each payload on its way out. The licence key and the application's name come from
 * NEW_RELIC_LICENSE_KEY and NEW_RELIC_APP_NAME (pm2 and the .env).
 *
 * A change here goes through review: the leak check (npm run newrelic:leak-check) must still pass.
 */
exports.config = {
    // The account must be in High Security Mode too, or New Relic refuses the connection
    high_security: true,
    // Nothing set in New Relic's interface can turn a setting back on
    ignore_server_configuration: true,

    // No attribute of any kind: no URL, header, parameter, user or custom value
    allow_all_headers: false,
    attributes: {enabled: false, include_enabled: false, include: [], exclude: ['*']},
    transaction_events: {enabled: true, attributes: {enabled: false, include: [], exclude: ['*']}},
    error_collector: {enabled: true, attributes: {enabled: false, include: [], exclude: ['*']}},
    browser_monitoring: {enable: false, attributes: {enabled: false, include: [], exclude: ['*']}},
    span_events: {enabled: false, attributes: {enabled: false, include: [], exclude: ['*']}},
    transaction_segments: {attributes: {enabled: false, include: [], exclude: ['*']}},

    // Errors: the class and where in the code, never the message (it may hold what was sent)
    strip_exception_messages: {enabled: true},

    // No trace of a single request, no query, no distributed trace (it adds headers to
    // the calls Solar makes to other services)
    transaction_tracer: {enabled: false, record_sql: 'off', attributes: {enabled: false, include: [], exclude: ['*']}},
    slow_sql: {enabled: false},
    distributed_tracing: {enabled: false},
    datastore_tracer: {instance_reporting: {enabled: false}, database_name_reporting: {enabled: false}},
    // An outgoing call is named by its host alone: Discord's webhook tokens, Apple's device
    // tokens and any id in a path stay here
    url_obfuscation: {enabled: true, regex: {pattern: '^/.*$', flags: '', replacement: '/*'}},

    // No log leaves (they hold IPs and paths), no custom event, nothing from other products
    application_logging: {enabled: false, forwarding: {enabled: false}, metrics: {enabled: false}, local_decorating: {enabled: false}},
    custom_insights_events: {enabled: false},
    ai_monitoring: {basic_telemetry: {enabled: false}, record_content: {enabled: false}},
    profiling: {enabled: false},
    security: {agent: {enabled: false}},
    opentelemetry: {enabled: false},
    code_level_metrics: {enabled: false},

    // The health checks are not transactions
    rules: {ignore: ['^/health$']},

    // No probing of cloud providers' metadata: the server is not in any of them
    utilization: {detect_aws: false, detect_azure: false, detect_azurefunction: false, detect_gcp: false, detect_pcf: false, detect_kubernetes: false, detect_docker: false},

    // The agent's own log: errors in the service's log (pm2), no file, no audit (its warnings
    // are about High Security Mode taking over settings that are already as strict)
    logging: {level: 'error', filepath: 'stdout'},
    audit_log: {enabled: false},
};
