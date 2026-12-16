import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applicationLink, applicationSignature, isValidApplicationLink} from './applicationLink.js';

test('application link: the same signature as the website (apps/web/lib/security/applicationLink.test.ts)', () => {
    const sig = applicationSignature('app1', 'test-secret');
    assert.equal(sig, 'ERWUYLuIM9HUQA9MtBR35hIlrllYLsDZfH8bKzd52FY');
    assert.ok(isValidApplicationLink('app1', sig, 'test-secret'));
    assert.ok(!isValidApplicationLink('app2', sig, 'test-secret'));
    assert.equal(applicationLink('https://x.org', 'app1', 'test-secret'), `https://x.org/candidature/app1?s=${sig}`);
});
