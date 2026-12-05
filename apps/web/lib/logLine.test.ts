import {test} from 'node:test';
import assert from 'node:assert/strict';
import {filterLogLines, joinContinuations, parseLogLine} from './logLine';

test('pino JSON after pm2 date: level, message, details and stack', () => {
    const l = parseLogLine('2026-12-04T11:55:53: {"level":50,"time":1733313353000,"pid":1,"hostname":"h","reqId":"r1","msg":"boom","statusCode":500,"err":{"message":"boom","stack":"Error: boom\\n    at x"}}');
    assert.equal(l.level, 'error');
    assert.equal(l.text, 'boom');
    assert.equal(l.time, 1733313353000);
    assert.equal(l.details, '{"statusCode":500}');
    assert.match(l.stack!, /at x/);
});

test('a line written in development keeps its date and level, a plain one its text', () => {
    const w = parseLogLine('2026-12-05 23:50:00.136 INFO  Server listening at http://127.0.0.1:3001');
    assert.equal(w.level, 'info');
    assert.equal(w.text, 'Server listening at http://127.0.0.1:3001');
    assert.ok(w.time);
    const n = parseLogLine('2026-12-05 23:49:43.514  GET /api/auth/get-session 200 in 58ms');
    assert.equal(n.level, undefined);
    assert.equal(n.text, 'GET /api/auth/get-session 200 in 58ms');
    const p = parseLogLine('2026-12-04T11:55:53: [scheduler] Starting');
    assert.equal(p.text, '[scheduler] Starting');
    assert.ok(p.time);
    assert.deepEqual(parseLogLine('\x1b[31mred\x1b[0m'), {time: undefined, text: 'red'});
});

test('a stack printed on its own lines stays with its message', () => {
    const lines = joinContinuations(['TypeError: x is undefined', '    at f (a.js:1:1)', '    at g (b.js:2:2)', 'next'].map(parseLogLine));
    assert.equal(lines.length, 2);
    assert.match(lines[0].stack!, /at g/);
});

test('filter: a level and those above, words in the message, details or stack', () => {
    const lines = ['{"level":30,"msg":"ok"}', '{"level":40,"msg":"slow","route":"/v1/x"}', '{"level":50,"msg":"fail"}', 'plain'].map(parseLogLine);
    assert.deepEqual(filterLogLines(lines, {level: 'warn'}).map(l => l.text), ['slow', 'fail']);
    assert.deepEqual(filterLogLines(lines, {query: '/V1/X'}).map(l => l.text), ['slow']);
    assert.equal(filterLogLines(lines, {}).length, 4);
});
