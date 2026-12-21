import {test} from 'node:test';
import assert from 'node:assert/strict';
import {attended, parseStatsRange, permanenceHalf} from './statsRange.js';

const error = (query: Parameters<typeof parseStatsRange>[0]) => {
    const result = parseStatsRange(query);
    return 'error' in result ? result.error : null;
};

test('rejects ranges over two years, reversed ranges and invalid input', () => {
    assert.equal(error({start: '0001-01-01', end: '9999-12-31'}), 'range_too_large');
    assert.equal(error({start: '2020-01-01', end: '2022-03-01'}), 'range_too_large');
    assert.equal(error({start: '2026-02-01', end: '2026-01-01'}), 'end_before_start');
    assert.equal(error({start: 'nope'}), 'invalid_date');
    assert.equal(error({interval: 'second'}), 'invalid_interval');
});

test('accepts the ranges used by the stats page', () => {
    assert.equal(error({}), null);
    assert.equal(error({start: '2024-01-01', end: '2025-12-31', interval: 'month'}), null);
});

test('NPEC: an écoute nobody took in charge; an old bot écoute that had a volunteer is taken (#14)', () => {
    assert.equal(attended({assignedUserId: 'u1'}), true);
    assert.equal(attended({assignedUserId: null, metadata: {}}), false);
    assert.equal(attended({assignedUserId: null, metadata: {legacy: {attended: true}}}), true);
    assert.equal(attended({assignedUserId: null, metadata: null}), false);
});

test('first or second half of the permanence an écoute opened in (#14)', () => {
    const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 1, h, m));
    const permanences = [{start: at(14), end: at(16)}, {start: at(20), end: at(23)}];
    assert.equal(permanenceHalf(at(14, 30), permanences), 1);
    assert.equal(permanenceHalf(at(15, 0), permanences), 2);
    assert.equal(permanenceHalf(at(21, 29), permanences), 1);
    assert.equal(permanenceHalf(at(22, 45), permanences), 2);
    assert.equal(permanenceHalf(at(18), permanences), null);
});
