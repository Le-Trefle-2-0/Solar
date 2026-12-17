import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ALERT_AFTER_MS, alertEmail, nextHealth, verdict, type BotHealth} from './botHealth.js';

const T = Date.UTC(2026, 11, 18, 20);
const ready: BotHealth = {lastSeen: T, discord: 'ready', since: T - 3600_000, ping: 40, alertedAt: null};

test('a bot that never reported is never an outage (not set up, a developer\'s computer)', () => {
    assert.equal(verdict(null, T), 'ok');
});

test('silent for three minutes: an outage; reconnecting to Discord as long: another', () => {
    assert.equal(verdict(ready, T + 60_000), 'ok');
    assert.equal(verdict(ready, T + ALERT_AFTER_MS + 1), 'silent');
    const reconnecting: BotHealth = {...ready, discord: 'reconnecting', since: T};
    assert.equal(verdict(reconnecting, T + 60_000), 'ok');
    assert.equal(verdict({...reconnecting, lastSeen: T + ALERT_AFTER_MS}, T + ALERT_AFTER_MS + 1), 'discord_lost');
});

test('the state\'s start moves only when it changes, or after a silence', () => {
    const same = nextHealth(ready, {discord: 'ready', ping: 50}, T + 60_000);
    assert.equal(same.since, ready.since);
    assert.equal(same.lastSeen, T + 60_000);
    const lost = nextHealth(ready, {discord: 'reconnecting', ping: null}, T + 60_000);
    assert.equal(lost.since, T + 60_000);
    const afterSilence = nextHealth(ready, {discord: 'ready', ping: 40}, T + ALERT_AFTER_MS + 60_000);
    assert.equal(afterSilence.since, T + ALERT_AFTER_MS + 60_000);
    // The outage told stays until the check says it is over
    assert.equal(nextHealth({...ready, alertedAt: T}, {discord: 'ready', ping: 1}, T + 1).alertedAt, T);
});

test('the e-mails say what is wrong, since when, and what to do', () => {
    const silent = alertEmail('silent', ready, T + 5 * 60_000);
    assert.match(silent.subject, /ne répond plus/);
    assert.match(silent.html, /pm2 logs solar-bot/);
    assert.match(silent.html, /18\/12\/2026 21:00/);
    const back = alertEmail('back', {...ready, alertedAt: T}, T + 12 * 60_000);
    assert.match(back.html, /environ 12 minutes/);
});
