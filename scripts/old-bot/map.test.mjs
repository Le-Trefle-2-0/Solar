import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {bestOverlap, mapHistoric, mapReport, mapService, parseCategories, personHash, toDate} from './map.mjs';

const sha = v => createHash('sha256').update(v).digest('hex');
const deps = {
    upgrade: h => `h1:up(${h.slice(0, 6)})`,
    pseudonymize: id => `h1:ps(${id})`,
    volunteerOf: id => (id === '111111111111111111' ? 'user-1' : null),
};

test('dates: Sequelize text and ms timestamps', () => {
    assert.equal(toDate('2025-03-04 10:20:30.000 +00:00').toISOString(), '2025-03-04T10:20:30.000Z');
    assert.equal(toDate(1741083630000).toISOString(), '2025-03-04T10:20:30.000Z');
    assert.equal(toDate('1741083630000').toISOString(), '2025-03-04T10:20:30.000Z');
    assert.equal(toDate(null), null);
    assert.equal(toDate('not a date'), null);
});

test('the person: the old SHA-256 is converted, a raw Discord id is hashed, anything else is no one', () => {
    const h = sha('222222222222222222');
    assert.equal(personHash(h, deps), `h1:up(${h.slice(0, 6)})`);
    assert.equal(personHash('222222222222222222', deps), 'h1:ps(222222222222222222)');
    assert.equal(personHash('h1:abc', deps), 'h1:abc');
    assert.equal(personHash('', deps), null);
    assert.equal(personHash('who?', deps), null);
});

test('categories: a JSON array, anything else is none', () => {
    assert.deepEqual(parseCategories('["Harcèlement"," Famille ",""]'), ['Harcèlement', 'Famille']);
    assert.deepEqual(parseCategories('oops'), []);
    assert.deepEqual(parseCategories(null), []);
});

test('a closed écoute becomes a finished ticket, with its transmission and volunteer', () => {
    const h = sha('222222222222222222');
    const {ticket, volunteerUnknown} = mapHistoric({
        id: 7, ticketID: '0042', ownerID: h, openTimestamp: 1741083630000, closeTimestamp: 1741087230000, duration: 3600000,
        attributed: '111111111111111111', problematic: 'Isolement', observations: 'Calme', complement: '', categories: '["Famille"]',
    }, deps);
    assert.equal(ticket.discordUserID, `h1:up(${h.slice(0, 6)})`);
    assert.equal(ticket.assignedUserId, 'user-1');
    assert.equal(ticket.statusName, 'commented');
    assert.equal(ticket.info, null);
    assert.deepEqual(ticket.categories, ['Famille']);
    assert.equal(ticket.updatedAt.getTime() - ticket.createdAt.getTime(), 3600000);
    assert.deepEqual(ticket.metadata.legacy, {source: 'letrefle-bot', key: '7-0', ticketID: '0042', durationMs: 3600000, attended: true});
    assert.equal(volunteerUnknown, false);
});

test('a very old écoute: no person, a volunteer not in Solar', () => {
    const {ticket, volunteerUnknown} = mapHistoric({id: 3, ticketID: '1', createdAt: '2022-07-04 12:00:00.000 +00:00', attributed: '999999999999999999'}, deps);
    assert.equal(ticket.discordUserID, `legacy:letrefle-bot:3-${new Date('2022-07-04T12:00:00Z').getTime().toString(36)}`);
    assert.equal(ticket.assignedUserId, null);
    assert.equal(volunteerUnknown, true);
    assert.deepEqual(mapHistoric({id: 4}, deps), {skip: 'no_date'});
});

test('a report becomes a vigilance on the same person', () => {
    const h = sha('222222222222222222');
    const {vigilance} = mapReport({id: 5, userID: h, reason: 'Troll', timestamp: 1741083630000}, deps);
    assert.equal(vigilance.id, 'legacybot_r5-0');
    assert.equal(vigilance.requesterHash, `h1:up(${h.slice(0, 6)})`);
    assert.equal(vigilance.category, 'Troll');
    assert.deepEqual(mapReport({id: 6, userID: '', reason: 'Troll'}, deps), {skip: 'no_person'});
});

test('availability becomes a presence on the permanence it overlaps most', () => {
    const at = (h, m = 0) => new Date(Date.UTC(2025, 2, 4, h, m));
    const events = [{id: 'a', start: at(14), end: at(16)}, {id: 'b', start: at(18), end: at(22)}];
    assert.equal(bestOverlap(events, at(15, 30), at(19)), 'b');
    assert.equal(bestOverlap(events, at(10), at(11)), null);
    const permanenceAt = (s, e) => bestOverlap(events, s, e);
    const {presence} = mapService({id: 9, userID: '111111111111111111', startTimestamp: at(18, 5).getTime(), endTimestamp: at(21).getTime()}, {...deps, permanenceAt});
    assert.deepEqual(presence, {id: 'legacybot_s9-0', eventId: 'b', userId: 'user-1', joinedAt: at(18, 5), leftAt: at(21)});
    assert.deepEqual(mapService({id: 10, userID: '111111111111111111', startTimestamp: at(18).getTime()}, {...deps, permanenceAt}), {skip: 'unfinished'});
    assert.deepEqual(mapService({id: 11, userID: '999999999999999999', startTimestamp: at(18).getTime(), endTimestamp: at(19).getTime()}, {...deps, permanenceAt}), {skip: 'volunteer_unknown'});
});
