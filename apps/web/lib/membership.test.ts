import {test} from 'node:test';
import assert from 'node:assert/strict';
import {membershipFields, normalizePhoneNumber} from './membership';
import {documentsBlocked} from './accountStanding';

test('adhésion requested: the account keeps the defaults (documents missing)', () => {
    assert.deepEqual(membershipFields(true), {});
    assert.equal(documentsBlocked({documentsStatus: 'missing'}), true);
});

test('adhésion not requested: the account starts validated and is not held', () => {
    const now = new Date(2026, 10, 27);
    const fields = membershipFields(false, now);
    assert.deepEqual(fields, {documentsStatus: 'validated', idCardStatus: 'validated', casierStatus: 'validated', documentsValidatedAt: now});
    assert.equal(documentsBlocked(fields), false);
});

test('phone numbers: French ones in pairs, others with their country code, anything else refused', () => {
    assert.equal(normalizePhoneNumber('0612345678'), '06 12 34 56 78');
    assert.equal(normalizePhoneNumber(' 06.12.34.56.78 '), '06 12 34 56 78');
    assert.equal(normalizePhoneNumber('+33 6 12 34 56 78'), '+33 6 12 34 56 78');
    assert.equal(normalizePhoneNumber('+33612345678'), '+33 6 12 34 56 78');
    assert.equal(normalizePhoneNumber('+32 470 12 34 56'), '+32470123456');
    assert.equal(normalizePhoneNumber('612345678'), null);
    assert.equal(normalizePhoneNumber('06 12 34'), null);
    assert.equal(normalizePhoneNumber('appelez-moi'), null);
    assert.equal(normalizePhoneNumber('+1234567890123456'), null);
});
