import {test} from 'node:test';
import assert from 'node:assert/strict';
import {listMissing, membershipFields, missingMembershipItems, normalizePhoneNumber} from './membership';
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

const complete = {
    firstName: 'Fiona', lastName: 'B', birthDate: new Date('1995-02-14'), phoneNumber: '06 12 34 56 78',
    addressNumber: '12', addressStreet: 'rue de la Paix', addressPostalCode: '75001', addressCity: 'Paris',
};

test('membership file: an empty sending is refused, everything is named', () => {
    const missing = missingMembershipItems({firstName: 'Fiona', idCardStatus: 'missing', casierStatus: 'missing'});
    assert.ok(missing.includes('le nom') && missing.includes('la ville'));
    assert.ok(missing.includes("la pièce d'identité") && missing.includes("l'extrait de casier judiciaire"));
    assert.ok(!missing.includes('le prénom'));
});

test('membership file: complete with both documents sent, or already sent and waiting, or validated', () => {
    assert.deepEqual(missingMembershipItems({...complete, idCardStatus: 'missing', casierStatus: 'missing'}, {idCard: true, casier: true}), []);
    assert.deepEqual(missingMembershipItems({...complete, idCardStatus: 'submitted', idCardFileId: 'f1', casierStatus: 'validated'}), []);
    // Refused: to send again
    assert.deepEqual(missingMembershipItems({...complete, idCardStatus: 'rejected', idCardFileId: 'f1', casierStatus: 'validated'}), ["la pièce d'identité"]);
    // A renewal resets the documents
    assert.deepEqual(missingMembershipItems({...complete, idCardStatus: 'missing', casierStatus: 'missing'}, {idCard: true}), ["l'extrait de casier judiciaire"]);
    // Blank text and an invalid date count as missing
    assert.deepEqual(missingMembershipItems({...complete, addressCity: '  ', birthDate: new Date('x'), idCardStatus: 'validated', casierStatus: 'validated'}), ['la date de naissance', 'la ville']);
});

test('missing items in one sentence', () => {
    assert.equal(listMissing(['la ville']), 'la ville');
    assert.equal(listMissing(['le nom', 'la ville', 'la pièce']), 'le nom, la ville et la pièce');
});
