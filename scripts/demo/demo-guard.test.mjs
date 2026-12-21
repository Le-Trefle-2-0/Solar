import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertDemoDatabase, databaseName, isDemoEmail} from './demo-guard.mjs';

test('the demo accounts', () => {
    assert.equal(isDemoEmail('Review@Demo.Letrefle.org '), true);
    assert.equal(isDemoEmail('someone@letrefle.org'), false);
    assert.equal(isDemoEmail('x@notdemo.letrefle.org.evil.com'), false);
});

test('only the demo database is filled', () => {
    assert.equal(databaseName('mysql://u:p@127.0.0.1:3306/solar_demo'), 'solar_demo');
    assert.equal(databaseName('mysql://u:p@127.0.0.1:3306/solar?ssl=true'), 'solar');
    assert.doesNotThrow(() => assertDemoDatabase('mysql://u:p@127.0.0.1:3306/solar_demo', {SOLAR_DEMO: '1'}));
    assert.throws(() => assertDemoDatabase('mysql://u:p@127.0.0.1:3306/solar', {SOLAR_DEMO: '1'}), /not the demo/);
    assert.throws(() => assertDemoDatabase('mysql://u:p@127.0.0.1:3306/solar_demo', {}), /SOLAR_DEMO=1/);
    assert.throws(() => assertDemoDatabase('', {SOLAR_DEMO: '1'}), /not the demo/);
});
