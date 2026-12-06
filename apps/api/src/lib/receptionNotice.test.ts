import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_RECEPTION_NOTICE, isValidReceptionNotice, noticeFor, RECEPTION_NOTICE_MAX, receptionNoticeText} from './receptionNotice.js';

test('reception notice: the text set, else the default', () => {
    assert.equal(receptionNoticeText(null), DEFAULT_RECEPTION_NOTICE);
    assert.equal(receptionNoticeText('   '), DEFAULT_RECEPTION_NOTICE);
    assert.equal(receptionNoticeText('  Fermé ce soir  '), 'Fermé ce soir');
    assert.equal(isValidReceptionNotice('x'.repeat(RECEPTION_NOTICE_MAX)), true);
    assert.equal(isValidReceptionNotice('x'.repeat(RECEPTION_NOTICE_MAX + 1)), false);
    assert.equal(isValidReceptionNotice(3), false);
});

test('reception notice: only while paused or closed early', () => {
    assert.equal(noticeFor({open: true, closesAt: 'c'}, 'n'), null);
    assert.equal(noticeFor({open: false, nextOpening: null}, 'n'), null);
    assert.equal(noticeFor({open: false, nextOpening: null, paused: true}, 'n'), 'n');
    assert.equal(noticeFor({open: false, nextOpening: null, closedEarly: true}, 'n'), 'n');
});
