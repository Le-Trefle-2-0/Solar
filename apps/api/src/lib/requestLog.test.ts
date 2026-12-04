import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isRoutineRequest, requestLogLevel, SLOW_REQUEST_MS} from './requestLog.js';

const ok = {statusCode: 200, ms: 12};

test('machines polling and checking are routine', () => {
    assert.ok(isRoutineRequest('GET', '/v1/internal/bot/credentials'));
    assert.ok(isRoutineRequest('POST', '/v1/internal/ws/channel-access'));
    assert.ok(isRoutineRequest('POST', '/v1/keys/check'));
    assert.ok(isRoutineRequest('GET', '/v1/bot/tickets/abc/pending'));
    assert.ok(isRoutineRequest('GET', '/v1/permanence/presence?x=1'));
    assert.ok(isRoutineRequest('OPTIONS', '/v1/planning'));
    assert.ok(isRoutineRequest('GET', '/health'));
});

test("people's actions are not routine, a bot's message neither", () => {
    assert.ok(!isRoutineRequest('GET', '/v1/planning'));
    assert.ok(!isRoutineRequest('POST', '/v1/permanence/presence'));
    assert.ok(!isRoutineRequest('POST', '/v1/bot/tickets/abc/messages'));
    assert.ok(!isRoutineRequest('GET', '/v1/botanic'));
});

test('routine requests only at the debug level while they go well', () => {
    assert.equal(requestLogLevel({method: 'GET', url: '/v1/bot/permanence', ...ok}), 'debug');
    assert.equal(requestLogLevel({method: 'GET', url: '/v1/planning', ...ok}), 'info');
});

test('a failing or slow request is always seen', () => {
    assert.equal(requestLogLevel({method: 'GET', url: '/v1/bot/permanence', statusCode: 500, ms: 3}), 'error');
    assert.equal(requestLogLevel({method: 'POST', url: '/v1/keys/check', statusCode: 401, ms: 3}), 'warn');
    assert.equal(requestLogLevel({method: 'GET', url: '/v1/permanence/presence', statusCode: 200, ms: SLOW_REQUEST_MS}), 'info');
});
