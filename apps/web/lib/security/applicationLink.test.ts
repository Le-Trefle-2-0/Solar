import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applicationLink, applicationSignature, isValidApplicationLink} from './applicationLink';

const SECRET = 'test-secret';

test('application link: signed for its application only', () => {
    const sig = applicationSignature('app1', SECRET);
    // Shared with apps/api/src/lib/applicationLink.test.ts: both sides sign the same way
    assert.equal(sig, 'ERWUYLuIM9HUQA9MtBR35hIlrllYLsDZfH8bKzd52FY');
    assert.ok(isValidApplicationLink('app1', sig, SECRET));
    assert.ok(!isValidApplicationLink('app2', sig, SECRET));
    assert.ok(!isValidApplicationLink('app1', sig.slice(1), SECRET));
    assert.ok(!isValidApplicationLink('app1', sig, 'other'));
    assert.ok(!isValidApplicationLink(undefined, sig, SECRET));
    assert.equal(applicationLink('https://letrefle.org/', 'app1', SECRET), `https://letrefle.org/candidature/app1?s=${sig}`);
});
