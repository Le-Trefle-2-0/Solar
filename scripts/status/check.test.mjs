import test from 'node:test';
import assert from 'node:assert/strict';
import {nextStatus, verdicts} from './check.mjs';

test('two failures in a row before an outage; back to operational at once (#346)', () => {
    assert.equal(nextStatus('operational', false), 'degraded_performance');
    assert.equal(nextStatus('degraded_performance', false), 'major_outage');
    assert.equal(nextStatus('major_outage', false), null);
    assert.equal(nextStatus('major_outage', true), 'operational');
    assert.equal(nextStatus('degraded_performance', true), 'operational');
    assert.equal(nextStatus('operational', true), null);
});

test('maintenance and checks that cannot tell leave the component alone', () => {
    assert.equal(nextStatus('under_maintenance', false), null);
    assert.equal(nextStatus('under_maintenance', true), null);
    assert.equal(nextStatus('operational', null), null);
});

test('the checks from the answers: the database and the bot need the API', () => {
    assert.deepEqual(verdicts({site: 200, api: 200, ws: 200, voice: 503, status: {database: 'ok', bot: 'unknown'}}),
        {site: true, api: true, realtime: true, voice: false, database: true, bot: null});
    assert.deepEqual(verdicts({site: 301, api: null, ws: 200, voice: 200, status: null}),
        {site: true, api: false, realtime: true, voice: true, database: null, bot: null});
    assert.deepEqual(verdicts({site: 502, api: 200, ws: 200, voice: 200, status: {database: 'down', bot: 'down'}}),
        {site: false, api: true, realtime: true, voice: true, database: false, bot: false});
});
