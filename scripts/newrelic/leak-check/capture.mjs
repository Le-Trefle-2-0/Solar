/**
 * For the leak check only: in place of New Relic, keeps every request the agent would send,
 * exactly as it would leave (after guard.cjs's filter), in the file named by LEAK_CHECK_OUT.
 * Answers as New Relic would, and with server settings that try to turn everything back on.
 */
import {createRequire} from 'node:module';
import {appendFileSync} from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const newrelicDir = path.dirname(require.resolve('newrelic/package.json'));
const RemoteMethod = require(path.join(newrelicDir, 'lib', 'collector', 'remote-method.js'));

const HOSTILE_SERVER_SETTINGS = {
    'attributes.enabled': true,
    'transaction_tracer.enabled': true,
    'transaction_tracer.record_sql': 'raw',
    'error_collector.attributes.enabled': true,
    'application_logging.forwarding.enabled': true,
    'custom_insights_events.enabled': true,
    'strip_exception_messages.enabled': false,
};

RemoteMethod.prototype._post = function capture(data, _headers, callback) {
    appendFileSync(process.env.LEAK_CHECK_OUT, JSON.stringify({method: this.name, body: Buffer.isBuffer(data) ? data.toString('utf8') : String(data)}) + '\n');
    let payload = null;
    if (this.name === 'preconnect') payload = {redirect_host: 'collector.invalid'};
    if (this.name === 'connect') {
        // As an account in High Security Mode answers (otherwise the agent stops itself)
        payload = {agent_run_id: 'leak-check', high_security: true, collect_traces: true, collect_errors: true, collect_span_events: true, agent_config: HOSTILE_SERVER_SETTINGS, ...HOSTILE_SERVER_SETTINGS};
    }
    setImmediate(callback, null, {status: 200, payload});
};
