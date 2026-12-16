import {test} from 'node:test';
import assert from 'node:assert/strict';
import {safeAppPath, sessionCookies} from './mobileWebSession';
import {documentGate} from './documentGate';

test('the web session code carries only the session cookies', () => {
    assert.deepEqual(
        sessionCookies('theme=dark; __Secure-better-auth.session_token=abc.sig%3D; other=1; better-auth.session_data=xyz'),
        [['__Secure-better-auth.session_token', 'abc.sig%3D'], ['better-auth.session_data', 'xyz']],
    );
    assert.deepEqual(sessionCookies(null), []);
    assert.deepEqual(sessionCookies('better-auth.session_token='), []);
    assert.deepEqual(sessionCookies('evil-better-auth.session_token=a; better-auth.x y=b'), []);
});

test('the web session code leads only to Solar pages', () => {
    for (const ok of ['/app', '/app/admin/users', '/app/admin/settings/site?x=1', '/app#top']) assert.equal(safeAppPath(ok), ok);
    for (const bad of [null, '', 'https://evil.example', '//evil.example', '/application', '/api/files/x',
        '/app//evil.example', '/app/\\evil', '/auth/sign-in', '/app/\nx', 'app/admin', `/app/${'a'.repeat(600)}`]) {
        assert.equal(safeAppPath(bad), null, String(bad));
    }
});

test('the administrative file is asked as the website asks it', () => {
    const now = new Date('2026-12-16T12:00:00Z');
    assert.equal(documentGate({documentsStatus: 'validated'}, false, now).show, false);
    assert.equal(documentGate({documentsStatus: 'submitted'}, false, now).show, false);
    // First sending, or refused: not to be put off, except by account managers
    assert.deepEqual(documentGate({documentsStatus: 'missing'}, false, now), {show: true, isRenewal: false, deadline: null, dismissible: false});
    assert.equal(documentGate({documentsStatus: 'rejected', documentsRenewalAt: new Date('2026-12-15')}, false, now).isRenewal, false);
    assert.equal(documentGate({documentsStatus: 'missing'}, true, now).dismissible, true);
    // Renewal: a fortnight, then no longer put off
    const recent = documentGate({documentsStatus: 'missing', documentsRenewalAt: new Date('2026-12-10T12:00:00Z')}, false, now);
    assert.equal(recent.isRenewal, true);
    assert.equal(recent.dismissible, true);
    assert.equal(recent.deadline?.toISOString(), '2026-12-24T12:00:00.000Z');
    assert.equal(documentGate({documentsStatus: 'missing', documentsRenewalAt: new Date('2026-11-20')}, false, now).dismissible, false);
});
