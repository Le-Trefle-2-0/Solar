import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileLine, levelNumber, parseLine, stripAnsi, timestamp, writtenLevel} from './format.mjs';

test("an API line becomes its level and message, the rest as details", () => {
    const p = parseLine('{"level":40,"time":1796385702441,"pid":1,"hostname":"h","reqId":"req-1","statusCode":401,"ms":1,"msg":"GET /v1/x 401 1ms"}');
    assert.equal(p.level, 'warn');
    assert.equal(p.text, 'GET /v1/x 401 1ms');
    assert.equal(p.time, 1796385702441);
    assert.deepEqual(JSON.parse(p.details), {statusCode: 401, ms: 1});
});

test("pm2's date in front of the JSON is skipped", () => {
    const p = parseLine('2026-12-04T11:55:53: {"level":30,"time":1,"msg":"API listening"}');
    assert.equal(p.level, 'info');
    assert.equal(p.text, 'API listening');
});

test('an error keeps its stack', () => {
    const p = parseLine(JSON.stringify({level: 50, time: 1, msg: 'boom', err: {message: 'boom', stack: 'Error: boom\n    at x'}}));
    assert.equal(p.level, 'error');
    assert.match(fileLine(p), /ERROR boom\nError: boom\n {4}at x$/);
});

test('any other line is kept as it is, without colours', () => {
    assert.deepEqual(parseLine('\x1b[32m✓ Compiled\x1b[0m in 1s\r'), {text: '✓ Compiled in 1s'});
    assert.deepEqual(parseLine('{"not":"pino"}'), {text: '{"not":"pino"}'});
    assert.equal(stripAnsi('\x1b[1m\x1b[34mweb\x1b[0m'), 'web');
});

test('levels by name or number', () => {
    assert.equal(levelNumber('warn'), 40);
    assert.equal(levelNumber('ERROR'), 50);
    assert.equal(levelNumber(30), 30);
    assert.equal(levelNumber(undefined), 0);
});

test('the date and the time, local, on screen and in the files', () => {
    const t = new Date(2026, 11, 4, 9, 5, 3, 7).getTime();
    assert.equal(timestamp(t), '2026-12-04 09:05:03');
    assert.equal(timestamp(t, {ms: true}), '2026-12-04 09:05:03.007');
    assert.match(fileLine({text: 'API listening', level: 'info'}, t), /^2026-12-04 09:05:03\.007 INFO  API listening$/);
});

test("a written line's level is read back, a plain one has none", () => {
    assert.equal(writtenLevel('2026-12-04 09:05:03.007 WARN  GET /x 404 1ms'), 'WARN');
    assert.equal(writtenLevel('2026-12-04 09:05:03.007 [db] Default roles verified'), undefined);
    assert.equal(writtenLevel('WARN something'), undefined);
});
