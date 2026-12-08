import {test} from 'node:test';
import assert from 'node:assert/strict';
import {NEW_ECOUTES_PER_HOUR, openerKey, resetOpenings, takeOpening} from './widgetOpenLimit.js';

test('IPv6 addresses of one /64 count as one', () => {
    assert.equal(openerKey('2001:db8:1:2::5'), openerKey('2001:db8:1:2:ffff:1:2:3'));
    assert.notEqual(openerKey('2001:db8:1:2::5'), openerKey('2001:db8:1:3::5'));
    assert.equal(openerKey('::ffff:1.2.3.4'), '1.2.3.4');
});

test('a few new écoutes an hour per address', () => {
    resetOpenings();
    for (let i = 0; i < NEW_ECOUTES_PER_HOUR; i++) assert.equal(takeOpening('2001:db8::' + i, 0), true);
    assert.equal(takeOpening('2001:db8::99', 10), false);
    assert.equal(takeOpening('1.2.3.4', 10), true);
    assert.equal(takeOpening('2001:db8::1', 60 * 60 * 1000 + 1), true);
});
