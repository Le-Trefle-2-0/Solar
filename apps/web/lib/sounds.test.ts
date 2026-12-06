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
    // Each note's envelope as playCue shapes it: up to its peak, then fading to 1/10 000 at its end
    const level = (n: {at: number; length: number; gain?: number; attack?: number}, t: number) => {
        const g = n.gain ?? 1, a = n.attack ?? 0.012, dt = t - n.at;
        if (dt < 0 || dt > n.length) return 0;
        return dt < a ? g : g * (0.0001 / g) ** ((dt - a) / (n.length - a));
    };
    for (const [id, cue] of Object.entries(SOUNDS)) {
        // Loudest moment: the envelopes summed (as if in phase), at volume 1 (master 0.5)
        const end = Math.max(...cue.notes.map(n => n.at + n.length));
        let peak = 0;
        for (let t = 0; t <= end; t += 0.002) peak = Math.max(peak, cue.notes.reduce((sum, n) => sum + level(n, t), 0));
        assert.ok(peak * 0.5 * (cue.level ?? 1) <= 1.05, `${id}: ${peak * 0.5 * (cue.level ?? 1)}`);
    }
});
