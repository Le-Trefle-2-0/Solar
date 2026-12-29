import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deliveryOf, expiredEmail, invitationUrl, reminderEmail} from './invitationNotices.js';

const APP = 'https://solar.test';

test('The reminder: less than 24 hours, the deadline in Paris time, the invitation\'s own link', () => {
    const url = invitationUrl(APP, 'abc123');
    assert.equal(url, 'https://solar.test/api/auth/reset-password/abc123?callbackURL=https%3A%2F%2Fsolar.test%2Fauth%2Freset-password');
    const {content} = reminderEmail('<b>Léa</b>', new Date('2027-01-10T17:30:00Z'), url);
    assert.match(content, /moins de 24 heures/);
    assert.match(content, /dimanche 10 janvier (à )?18:30/);
    assert.ok(content.includes(`href="${url}"`));
    assert.ok(content.includes('&lt;b&gt;Léa'));
});

test('Once expired: the address to type, and the page that gives a new link', () => {
    const {content} = expiredEmail('Léa', 'lea@test.fr', APP);
    assert.ok(content.includes('href="https://solar.test/auth/forgot-password"'));
    assert.ok(content.includes('lea@test.fr'));
    assert.match(content, /une heure/);
});

test('Delivery: received or refused; an opening reported by Resend is not kept as such', () => {
    assert.equal(deliveryOf('sent'), null);
    assert.equal(deliveryOf('delivery_delayed'), null);
    assert.deepEqual(deliveryOf('opened'), {delivery: 'delivered'});
    assert.equal(deliveryOf('bounced')?.delivery, 'bounced');
    assert.ok(deliveryOf('bounced')?.sendError);
});
