import {test} from 'node:test';
import assert from 'node:assert/strict';
import {byVolunteer, permanenceWhen, planningChangeEmail, planningChangeNotice} from './planningNotices.js';

const p1 = {id: 'e1', title: 'Permanence', start: new Date('2026-12-21T19:00:00Z'), end: new Date('2026-12-21T22:00:00Z')};
const p2 = {id: 'e2', title: 'Permanence', start: new Date('2026-12-22T19:00:00Z'), end: new Date('2026-12-22T22:00:00Z')};

test('when: the day and hours in Paris', () => {
    assert.equal(permanenceWhen(p1), 'lundi 21 décembre, 20:00-23:00');
});

test('one notice per volunteer, listing their permanences in order', () => {
    const map = byVolunteer([{...p2, userIds: ['a', 'b', 'b']}, {...p1, userIds: ['a']}]);
    assert.deepEqual([...map.keys()].sort(), ['a', 'b']);
    assert.deepEqual(map.get('a')!.map(p => p.id), ['e1', 'e2']);
    assert.deepEqual(map.get('b')!.map(p => p.id), ['e2']);
    assert.equal('userIds' in map.get('a')![0], false);
});

test('push notice: one cancelled permanence opens it, deleted ones open the planning', () => {
    const cancelled = planningChangeNotice('cancelled', [p1]);
    assert.equal(cancelled.title, 'Permanence annulée');
    assert.match(cancelled.body, /lundi 21 décembre, 20:00-23:00.*est annulée/);
    assert.deepEqual(cancelled.data, {kind: 'planning', eventId: 'e1'});

    const deleted = planningChangeNotice('deleted', [p1, p2]);
    assert.equal(deleted.title, 'Permanences supprimées');
    assert.match(deleted.body, /^2 permanences .* sont supprimées du planning/);
    assert.deepEqual(deleted.data, {kind: 'planningChanged'});
});

test('e-mail: the reason when there is one, escaped, and what happens to the registration', () => {
    const {subject, html} = planningChangeEmail('cancelled', [p1], 'Pas assez de <bénévoles>');
    assert.equal(subject, 'Permanence annulée');
    assert.match(html, /Motif :<\/strong> Pas assez de &lt;bénévoles&gt;/);
    assert.match(html, /si elle est rétablie, votre inscription sera conservée/);
    assert.doesNotMatch(planningChangeEmail('deleted', [p1, p2]).html, /Motif/);
    assert.equal(planningChangeEmail('deleted', [p1, p2]).subject, '2 permanences sont supprimées');
    assert.match(planningChangeEmail('restored', [p1]).html, /Votre inscription est conservée/);
});
