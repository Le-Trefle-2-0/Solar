/**
 * The microphone and speakers of this device for voice calls (Paramètres > Audio), kept in the
 * browser: device ids only mean something on the computer that gave them.
 */

export type AudioPrefs = {
    /** The microphone; empty for the system's default. */
    inputDeviceId: string;
    /** The speakers or headphones; empty for the system's default. */
    outputDeviceId: string;
    /** The other person's voice, 0 to 1. */
    outputVolume: number;
    noiseSuppression: boolean;
    echoCancellation: boolean;
    /** The browser evens out the microphone's level. */
    autoGainControl: boolean;
    /** Calls start with the microphone off. */
    muteOnJoin: boolean;
    /** The microphone is only on while a key is held down. */
    pushToTalk: boolean;
    /** That key, as KeyboardEvent.code (where the key is, whatever the keyboard's layout). */
    pushToTalkCode: string;
    /** Its name as the keyboard showed it when chosen ("²", "F8"). */
    pushToTalkLabel: string;
};

export const AUDIO_PREFS_KEY = 'solar-audio';

export const DEFAULT_AUDIO_PREFS: AudioPrefs = {
    inputDeviceId: '',
    outputDeviceId: '',
    outputVolume: 1,
    noiseSuppression: true,
    echoCancellation: true,
    autoGainControl: true,
    muteOnJoin: false,
    pushToTalk: false,
    // The key left of 1: unused while typing (² on French keyboards)
    pushToTalkCode: 'Backquote',
    pushToTalkLabel: '²',
};

/** Sent when the preferences change, so a call in progress follows them (push-to-talk). */
export const AUDIO_PREFS_EVENT = 'solar:audio-prefs';

export function readAudioPrefs(): AudioPrefs {
    if (typeof window === 'undefined') return DEFAULT_AUDIO_PREFS;
    try {
        const saved = JSON.parse(localStorage.getItem(AUDIO_PREFS_KEY) ?? '{}');
        const prefs = {...DEFAULT_AUDIO_PREFS, ...(saved && typeof saved === 'object' ? saved : {})};
        prefs.outputVolume = Math.min(1, Math.max(0, Number(prefs.outputVolume) || 0));
        return prefs;
    } catch {
        return DEFAULT_AUDIO_PREFS;
    }
}

export function saveAudioPrefs(prefs: AudioPrefs) {
    try {
        localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify(prefs));
    } catch {
        // No storage (private browsing): used for this visit only
    }
    window.dispatchEvent(new Event(AUDIO_PREFS_EVENT));
}

/** Changes some preferences, keeping the others as saved (several cards of the settings share them). */
export function updateAudioPrefs(patch: Partial<AudioPrefs>): AudioPrefs {
    const next = {...readAudioPrefs(), ...patch};
    saveAudioPrefs(next);
    return next;
}

/** A key's name for the settings and the voice panel: "F8", "²", "Espace". */
export function keyLabel(event: Pick<KeyboardEvent, 'key' | 'code'>): string {
    const names: Record<string, string> = {
        ' ': 'Espace', Control: 'Ctrl', Shift: 'Maj', Alt: 'Alt', AltGraph: 'Alt Gr', Meta: 'Cmd',
        CapsLock: 'Verr. maj', Tab: 'Tab', Insert: 'Inser', Pause: 'Pause', ScrollLock: 'Arrêt défil',
    };
    if (names[event.key]) return names[event.key];
    if (event.key.length === 1) return event.key.toUpperCase();
    return event.key || event.code;
}

/** Keys that write text: as push-to-talk key, they still type in a text field. */
export const isWritingKey = (code: string) => /^(Key[A-Z]|Digit\d|Numpad\d|Space|Enter|Backspace)$/.test(code);

/**
 * Whether a key event is the push-to-talk key. Everywhere for keys that write nothing useful (²,
 * F-keys…); for letters, digits and Space, not while typing in a text field.
 */
export function isPushToTalkKey(event: KeyboardEvent, prefs: AudioPrefs): boolean {
    if (!prefs.pushToTalk || event.code !== prefs.pushToTalkCode) return false;
    if (!isWritingKey(event.code)) return true;
    const target = event.target as HTMLElement | null;
    return !(target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)));
}

/** What getUserMedia asks for: the chosen microphone if it is still there, the browser's processing. */
export function microphoneConstraints(prefs: AudioPrefs): MediaTrackConstraints {
    return {
        // "ideal": a microphone unplugged since falls back to the default one instead of failing
        ...(prefs.inputDeviceId ? {deviceId: {ideal: prefs.inputDeviceId}} : {}),
        echoCancellation: prefs.echoCancellation,
        noiseSuppression: prefs.noiseSuppression,
        autoGainControl: prefs.autoGainControl,
    };
}

/** Whether this browser lets a page choose the speakers (Chrome, Edge, the Windows app; not Safari). */
export const canChooseOutput = () =>
    typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

/** Plays `audio` on the chosen speakers and at the chosen volume; the default ones if that fails. */
export async function routeAudio(audio: HTMLAudioElement, prefs: AudioPrefs) {
    audio.volume = prefs.outputVolume;
    if (!prefs.outputDeviceId || !canChooseOutput()) return;
    try {
        await (audio as HTMLAudioElement & { setSinkId(id: string): Promise<void> }).setSinkId(prefs.outputDeviceId);
    } catch {
        // Unplugged since: the default speakers
    }
}
