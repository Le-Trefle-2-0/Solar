import {test} from 'node:test';
import assert from 'node:assert/strict';
import {describeDevice} from './devices';

test('Solar apps are named as such, whatever their network stack says', () => {
    assert.deepEqual(describeDevice('Solar/112 CFNetwork/3860.700.2 Darwin/25.6.0'),
        {label: 'Application Solar · iPhone', kind: 'phone', app: true});
    assert.equal(describeDevice('okhttp/4.12.0').label, 'Application Solar · Android');
    assert.deepEqual(describeDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0 SolarDesktop/0.1.0'),
        {label: 'Application Solar · Windows', kind: 'computer', app: true});
    assert.equal(describeDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) SolarDesktop/0.1.0').label,
        'Application Solar · macOS');
});

test('browsers: the browser and the system, phones as phones', () => {
    assert.equal(describeDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0').label,
        'Edge · Windows');
    const iphone = describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1');
    assert.deepEqual(iphone, {label: 'Safari · iPhone', kind: 'phone', app: false});
    assert.equal(describeDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0').label, 'Firefox · macOS');
    assert.equal(describeDevice('Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36').label,
        'Chrome · Android');
    assert.equal(describeDevice(null).label, 'Appareil inconnu');
    assert.equal(describeDevice('curl/8.0').label, 'Appareil inconnu');
});

test('push-to-talk key: everywhere for ² or F8, not while typing for a letter', async () => {
    const {DEFAULT_AUDIO_PREFS, isPushToTalkKey} = await import('./audio-prefs');
    const on = {...DEFAULT_AUDIO_PREFS, pushToTalk: true};
    const key = (code: string, tagName = 'BODY') => ({code, key: 'x', target: {tagName, isContentEditable: false}}) as unknown as KeyboardEvent;
    assert.equal(isPushToTalkKey(key('Backquote', 'TEXTAREA'), on), true);
    assert.equal(isPushToTalkKey(key('Backquote'), {...on, pushToTalk: false}), false);
    assert.equal(isPushToTalkKey(key('KeyV'), {...on, pushToTalkCode: 'KeyV'}), true);
    assert.equal(isPushToTalkKey(key('KeyV', 'TEXTAREA'), {...on, pushToTalkCode: 'KeyV'}), false);
    assert.equal(isPushToTalkKey(key('F8'), on), false);
});
