import {test} from 'node:test';
import assert from 'node:assert/strict';
import {confirmedDonation, type HelloAssoCheckoutIntentDetails, parseCheckoutIntentId} from './helloasso';

const authorized = (over: Partial<NonNullable<HelloAssoCheckoutIntentDetails['order']>> = {}): HelloAssoCheckoutIntentDetails => ({
    id: 42,
    metadata: {isRecurring: 'false', amount: '20'},
    order: {
        id: 9001,
        checkoutIntentId: 42,
        amount: {total: 2300, vat: 0, discount: 0},
        items: [{id: 1, amount: 2000, type: 'Donation', state: 'Processed'}],
        payments: [{id: 5, amount: 2300, amountTip: 300, state: 'Authorized', installmentNumber: 1}],
        ...over,
    },
});

test('checkout intent ids: digits only, within 32 bits', () => {
    assert.equal(parseCheckoutIntentId('42'), 42);
    assert.equal(parseCheckoutIntentId(['42', '43']), 42);
    for (const bad of [undefined, '', 'abc', '42abc', '-1', '0', '1.5', '../42', '99999999999', '2147483648']) {
        assert.equal(parseCheckoutIntentId(bad), null, String(bad));
    }
});

test('an authorized payment: the gift without the voluntary contribution, the order id', () => {
    assert.deepEqual(confirmedDonation(authorized(), 42), {ok: true, orderId: '9001', value: 20});
});

test('a monthly gift: only the first payment counts', () => {
    const intent = authorized({
        items: [{id: 1, amount: 3000, type: 'MonthlyDonation', state: 'Processed'}],
        payments: [
            {id: 7, amount: 1000, state: 'Pending', installmentNumber: 2},
            {id: 6, amount: 1000, amountTip: 0, state: 'Authorized', installmentNumber: 1},
        ],
    });
    assert.deepEqual(confirmedDonation(intent, 42), {ok: true, orderId: '9001', value: 10});
});

test('no order, a refused payment or another intent: not confirmed', () => {
    assert.equal(confirmedDonation(null, 42).ok, false);
    assert.equal(confirmedDonation({id: 42, metadata: {amount: '20'}}, 42).ok, false);
    assert.equal(confirmedDonation({id: 42, order: null}, 42).ok, false);
    assert.equal(confirmedDonation(authorized(), 43).ok, false);
    assert.equal(confirmedDonation(authorized({checkoutIntentId: 41}), 42).ok, false);
    assert.equal(confirmedDonation(authorized({payments: [{amount: 2000, state: 'Refused'}]}), 42).ok, false);
    assert.equal(confirmedDonation(authorized({payments: []}), 42).ok, false);
});

test('without amounts in the order, the amount the site asked for', () => {
    const intent = authorized({items: [], payments: [{state: 'Authorized'}]});
    assert.deepEqual(confirmedDonation(intent, 42), {ok: true, orderId: '9001', value: 20});
    assert.equal(confirmedDonation({...intent, metadata: null}, 42).ok, false);
});
