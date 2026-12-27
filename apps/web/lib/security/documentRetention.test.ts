import test from 'node:test';
import assert from 'node:assert/strict';
import {approval, documentsToDelete, ORPHAN_UPLOAD_AGE_MS} from './documentRetention';

test('documents: the current ones stay; replaced ones go at once, unattached uploads after a day', () => {
    const now = Date.now();
    const recent = new Date(now - 60_000);
    const old = new Date(now - ORPHAN_UPLOAD_AGE_MS - 1);
    const uploads = [
        {id: 'current', createdAt: old},
        {id: 'replaced', createdAt: recent},
        {id: 'just-uploaded', createdAt: recent},
        {id: 'abandoned', createdAt: old},
    ];
    assert.deepEqual(documentsToDelete(uploads, new Set(['current']), new Set(['replaced']), now), ['replaced', 'abandoned']);
});

const sent = {idCardFileId: 'id', idCardStatus: 'submitted', casierFileId: 'cas', casierStatus: 'submitted'};

test('validation: the file goes with it, the other document waits', () => {
    const {data, released, complete} = approval(sent, ['idCard']);
    assert.deepEqual(data, {idCardStatus: 'validated', idCardRejectReason: null, idCardFileId: null});
    assert.deepEqual(released, ['id']);
    assert.equal(complete, false);
});

test('validation: the last document completes the file, whose first one is already deleted', () => {
    const now = new Date();
    const {data, released, complete} = approval({...sent, idCardFileId: null, idCardStatus: 'validated'}, ['casier'], now);
    assert.equal(complete, true);
    assert.equal(data.documentsStatus, 'validated');
    assert.equal(data.documentsValidatedAt, now);
    assert.deepEqual(released, ['cas']);
    assert.deepEqual(approval(sent, ['idCard', 'casier']).released, ['id', 'cas']);
});

test('validation: a file sent for both documents stays until the second is validated', () => {
    const same = {...sent, casierFileId: 'id'};
    assert.deepEqual(approval(same, ['idCard']).released, []);
    assert.deepEqual(approval(same, ['idCard', 'casier']).released, ['id']);
});
