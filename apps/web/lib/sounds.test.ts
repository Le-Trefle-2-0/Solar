import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_SOUND_PREFS, mergeSoundPrefs, SOUND_EVENTS, SOUNDS} from './sounds';

test('saved sound choices: completed with the defaults, unknown sounds and bad values refused', () => {
    assert.deepEqual(mergeSoundPrefs(null), DEFAULT_SOUND_PREFS);
    const merged = mergeSoundPrefs({
        enabled: false, volume: 3, events: {ticketMessage: {enabled: false, sound: 'bell'}, voiceJoin: {sound: 'nope'}},
    });
    assert.equal(merged.enabled, false);
    assert.equal(merged.volume, 1);
    assert.deepEqual(merged.events.ticketMessage, {enabled: false, sound: 'bell'});
    assert.deepEqual(merged.events.voiceJoin, DEFAULT_SOUND_PREFS.events.voiceJoin);
    assert.deepEqual(merged.events.ticketOpened, DEFAULT_SOUND_PREFS.events.ticketOpened);
});

test('every event has a default sound that exists', () => {
    for (const e of SOUND_EVENTS) assert.ok(DEFAULT_SOUND_PREFS.events[e.id].sound in SOUNDS, e.id);
});

test('no cue goes past full scale: notes ringing together, times its level and the top volume', async () => {
    const {SOUNDS} = await import('./sounds');
    for (const [id, cue] of Object.entries(SOUNDS)) {
        // Loudest moment: the notes sounding at once (each one's peak), at volume 1 (master 0.5)
        const peak = Math.max(...cue.notes.map(n => cue.notes
            .filter(m => m.at <= n.at + 0.012 && n.at + 0.012 < m.at + m.length * 0.5)
            .reduce((sum, m) => sum + (m.gain ?? 1), 0)));
        assert.ok(peak * 0.5 * (cue.level ?? 1) <= 1.05, `${id}: ${peak * 0.5 * (cue.level ?? 1)}`);
    }
});
