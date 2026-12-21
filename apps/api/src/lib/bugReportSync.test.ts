import {test} from 'node:test';
import assert from 'node:assert/strict';
import {type IssueState, type LinkedReport, syncedFields, versionOfMilestone} from './bugReportSync.js';
import {bugNoticeText} from './bugReportNotice.js';

const now = new Date('2026-12-21T12:00:00Z');
const earlier = new Date('2026-12-21T11:00:00Z');

const report = (over: Partial<LinkedReport> = {}): LinkedReport =>
    ({status: 'NEW', githubState: null, githubCheckedAt: null, resolvedAt: null, ...over});
const issue = (over: Partial<IssueState> = {}): IssueState =>
    ({title: 'Le bouton ne répond pas', state: 'open', stateReason: null, milestone: 'Release 1.1.0', ...over});

test('the version a milestone names', () => {
    assert.equal(versionOfMilestone('Release 1.1.0'), '1.1.0');
    assert.equal(versionOfMilestone('Plus tard'), null);
    assert.equal(versionOfMilestone(null), null);
});

test('a new report linked to an open issue is planned, and the member is told once', () => {
    const first = syncedFields(report(), issue(), now);
    assert.equal(first.data.status, 'PLANNED');
    assert.equal(first.data.githubState, 'open');
    assert.equal(first.data.githubMilestone, 'Release 1.1.0');
    assert.equal(first.data.githubCheckedAt, now);
    assert.deepEqual(first.notice, {kind: 'taken', milestone: '1.1.0'});

    const again = syncedFields(report({status: 'PLANNED', githubState: 'open', githubCheckedAt: earlier}), issue(), now);
    assert.equal(again.notice, null);
});

test('while the issue stays open, the status set by hand is kept', () => {
    for (const status of ['IN_PROGRESS', 'PLANNED', 'DEFERRED', 'RESOLVED'] as const) {
        const {data, notice} = syncedFields(report({status, githubState: 'open', githubCheckedAt: earlier}), issue(), now);
        assert.equal(data.status, status);
        assert.equal(notice, null);
    }
});

test('closed as done: resolved, fixed in its milestone, and the member is told', () => {
    const {data, notice} = syncedFields(report({status: 'IN_PROGRESS', githubState: 'open', githubCheckedAt: earlier}),
        issue({state: 'closed', stateReason: 'completed'}), now);
    assert.equal(data.status, 'RESOLVED');
    assert.equal(data.fixedIn, '1.1.0');
    assert.equal(data.resolvedAt, now);
    assert.deepEqual(notice, {kind: 'fixed', version: '1.1.0'});
});

test('closed without a milestone: resolved, no version', () => {
    const {data, notice} = syncedFields(report({status: 'PLANNED', githubState: 'open', githubCheckedAt: earlier}),
        issue({state: 'closed', stateReason: 'completed', milestone: null}), now);
    assert.equal(data.fixedIn, null);
    assert.deepEqual(notice, {kind: 'fixed', version: null});
});

test('linked to an issue already closed: resolved and told it is fixed, not that it was taken up', () => {
    const {data, notice} = syncedFields(report(), issue({state: 'closed', stateReason: 'completed'}), now);
    assert.equal(data.status, 'RESOLVED');
    assert.deepEqual(notice, {kind: 'fixed', version: '1.1.0'});
});

test('already resolved by hand, then the issue closes: no second notice', () => {
    const {data, notice} = syncedFields(report({status: 'RESOLVED', githubState: 'open', githubCheckedAt: earlier, resolvedAt: earlier}),
        issue({state: 'closed', stateReason: 'completed'}), now);
    assert.equal(data.status, 'RESOLVED');
    assert.equal('resolvedAt' in data, false);
    assert.equal(notice, null);
});

test('closed as not planned: put off, nothing sent', () => {
    const {data, notice} = syncedFields(report({status: 'PLANNED', githubState: 'open', githubCheckedAt: earlier}),
        issue({state: 'closed', stateReason: 'not_planned'}), now);
    assert.equal(data.status, 'DEFERRED');
    assert.equal(data.fixedIn, null);
    assert.equal(notice, null);
});

test('closed as a duplicate: the status stays', () => {
    const {data, notice} = syncedFields(report({status: 'PLANNED', githubState: 'open', githubCheckedAt: earlier}),
        issue({state: 'closed', stateReason: 'duplicate'}), now);
    assert.equal(data.status, 'PLANNED');
    assert.equal(notice, null);
});

test('reopened: planned again, no longer resolved', () => {
    const {data, notice} = syncedFields(report({status: 'RESOLVED', githubState: 'closed', githubCheckedAt: earlier, resolvedAt: earlier}),
        issue({state: 'open', stateReason: 'reopened'}), now);
    assert.equal(data.status, 'PLANNED');
    assert.equal(data.resolvedAt, null);
    assert.equal(data.fixedIn, null);
    assert.equal(notice, null);
});

test('the notices say what happened, with the version when there is one', () => {
    assert.match(bugNoticeText({kind: 'taken', milestone: '1.1.0'}).body, /prévu pour Solar 1\.1\.0/);
    assert.match(bugNoticeText({kind: 'taken', milestone: null}).body, /validé/);
    assert.match(bugNoticeText({kind: 'fixed', version: '1.1.0'}).body, /arrive avec Solar 1\.1\.0/);
    assert.equal(bugNoticeText({kind: 'fixed', version: null}).title, 'Votre signalement est corrigé');
});
