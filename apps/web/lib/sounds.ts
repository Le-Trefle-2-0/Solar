/**
 * The app's sounds: short cues synthesised with Web Audio (no audio files), the events that play
 * them, and this device's choices (Paramètres > Sons), kept in the browser like the audio settings.
 */

import {readAudioPrefs} from '@/lib/audio-prefs';

/** One note of a cue: when it starts (s), how long it rings (s), its pitch (Hz). */
type Note = { at: number; length: number; freq: number; type?: OscillatorType; gain?: number; glideTo?: number; attack?: number };

/** The time over which a note fades to the engine's floor (1/10 000), for a decay of time constant `tau` (s) */
const fadeOver = (tau: number) => tau * Math.log(1e4);

/**
 * A marimba note: the bar's tone, its fourth harmonic and the mallet's brief tick, each fading on
 * its own; a lower bar rings longer.
 */
function marimba(at: number, freq: number): Note[] {
    const decay = 0.32 * Math.sqrt(523 / freq);
    return [
        {at, freq, length: fadeOver(decay), gain: 0.55, attack: 0.004},
        {at, freq: freq * 4, length: fadeOver(0.035), gain: 0.066, attack: 0.003},
        {at, freq: freq * 9.9, length: fadeOver(0.006), gain: 0.0165, attack: 0.002},
    ];
}

const NOTE_HZ = {G4: 392, A4: 440, B4: 493.88, D5: 587.33, E5: 659.26} as const;

/**
 * The incoming call's ringtone, in a voice's range: three "ta-ta-TAM" ending higher each time
 * (sixteenths of RINGTONE_STEP), played twice with a breath of RINGTONE_GAP. The call rings it again
 * after a pause (context/DirectCall.tsx).
 */
const RINGTONE_STEP = 0.16;
const RINGTONE_GAP = 0.6;
const RINGTONE_MOTIF: [number, keyof typeof NOTE_HZ][] = [
    [0, 'G4'], [1, 'A4'], [2, 'D5'], [4, 'G4'], [5, 'A4'], [6, 'E5'], [8, 'G4'], [9, 'A4'], [10, 'B4'], [11, 'D5'],
];

function ringtoneNotes(): Note[] {
    const motifLength = (RINGTONE_MOTIF[RINGTONE_MOTIF.length - 1][0] + 1) * RINGTONE_STEP;
    return [0, motifLength + RINGTONE_GAP].flatMap(start =>
        RINGTONE_MOTIF.flatMap(([step, note]) => marimba(start + step * RINGTONE_STEP, NOTE_HZ[note])));
}

export type SoundId = 'chime' | 'bell' | 'bubble' | 'soft' | 'alert' | 'ringtone' | 'rise' | 'fall' | 'click' | 'tick';

/** `level`: short cues sound quieter than long ones at the same volume, so they are raised a little. */
export const SOUNDS: Record<SoundId, { label: string; notes: Note[]; level?: number }> = {
    chime: {label: 'Carillon', notes: [{at: 0, length: 0.5, freq: 784}, {at: 0.14, length: 0.6, freq: 1047}, {at: 0.28, length: 0.8, freq: 1319}]},
    bell: {label: 'Clochette', notes: [{at: 0, length: 1.1, freq: 1568, gain: 0.7}, {at: 0, length: 1.1, freq: 2093, gain: 0.25}, {at: 0.22, length: 1.1, freq: 1568, gain: 0.6}]},
    // Two rising "bloops", rounder and longer than one short glide that got lost
    bubble: {label: 'Bulle', notes: [
        {at: 0, length: 0.14, freq: 440, glideTo: 880, type: 'triangle'},
        {at: 0.13, length: 0.2, freq: 587, glideTo: 1175, type: 'triangle'},
        {at: 0.13, length: 0.2, freq: 1175, gain: 0.25},
    ], level: 1.5},
    soft: {label: 'Douce', notes: [{at: 0, length: 0.45, freq: 660, type: 'triangle'}, {at: 0.18, length: 0.6, freq: 880, type: 'triangle'}]},
    alert: {label: 'Appel', notes: [{at: 0, length: 0.2, freq: 988, type: 'square', gain: 0.35}, {at: 0.24, length: 0.2, freq: 988, type: 'square', gain: 0.35}, {at: 0.48, length: 0.35, freq: 1319, type: 'square', gain: 0.35}]},
    // An incoming call: a marimba motif played twice, with a breath between (ringtone below)
    ringtone: {label: 'Sonnerie', notes: ringtoneNotes(), level: 1.3},
    rise: {label: 'Montée', notes: [{at: 0, length: 0.18, freq: 587}, {at: 0.12, length: 0.3, freq: 880}]},
    fall: {label: 'Descente', notes: [{at: 0, length: 0.18, freq: 880}, {at: 0.12, length: 0.3, freq: 587}]},
    // Microphone on and off: two notes going up or down, as in Discord, long enough to be heard
    click: {label: 'Micro ouvert', notes: [
        {at: 0, length: 0.11, freq: 659, type: 'triangle'},
        {at: 0.09, length: 0.18, freq: 988, type: 'triangle'},
    ], level: 1.4},
    tick: {label: 'Micro coupé', notes: [
        {at: 0, length: 0.11, freq: 988, type: 'triangle'},
        {at: 0.09, length: 0.18, freq: 587, type: 'triangle'},
    ], level: 1.4},
};

export type SoundEvent = 'ticketOpened' | 'ticketAssigned' | 'ticketMessage' | 'permanenceStart' | 'directCall' | 'voiceJoin' | 'voiceLeave' | 'voiceMute' | 'voiceUnmute';

export const SOUND_EVENTS: { id: SoundEvent; label: string; help: string; group: 'Écoutes' | 'Permanence' | 'Vocal' }[] = [
    {id: 'ticketOpened', group: 'Écoutes', label: 'Nouvelle écoute en attente', help: "Pendant vos permanences, si vous pouvez attribuer les écoutes."},
    {id: 'ticketAssigned', group: 'Écoutes', label: 'Écoute attribuée', help: 'Une écoute vient de vous être confiée.'},
    {id: 'ticketMessage', group: 'Écoutes', label: 'Message dans une de vos écoutes', help: "Sauf si vous lisez déjà cette conversation."},
    {id: 'permanenceStart', group: 'Permanence', label: 'Début de permanence', help: "Au moment du rappel choisi dans Notifications."},
    {id: 'directCall', group: 'Vocal', label: 'Appel entrant', help: "Un membre vous appelle en message privé : la sonnerie revient jusqu'à ce que vous répondiez (sauf en « Ne pas déranger »)."},
    {id: 'voiceJoin', group: 'Vocal', label: "Quelqu'un rejoint le vocal", help: 'Et quand vous êtes connecté·e.'},
    {id: 'voiceLeave', group: 'Vocal', label: "Quelqu'un quitte le vocal", help: 'Et quand vous partez.'},
    {id: 'voiceMute', group: 'Vocal', label: 'Micro coupé', help: 'Avec le bouton micro (pas avec « appuyer pour parler »).'},
    {id: 'voiceUnmute', group: 'Vocal', label: 'Micro réactivé', help: 'Avec le bouton micro.'},
];

export type SoundPrefs = {
    /** Every sound of the app, at once. */
    enabled: boolean;
    /** 0 to 1, for all the sounds. */
    volume: number;
    /** '' the system's output, 'calls' the one chosen for calls, or a device id. */
    outputDeviceId: string;
    events: Record<SoundEvent, { enabled: boolean; sound: SoundId }>;
    /** The new écoute's sound comes back until a volunteer takes it. */
    repeatTicketOpened: boolean;
};

export const SOUND_PREFS_KEY = 'solar-sounds';

export const DEFAULT_SOUND_PREFS: SoundPrefs = {
    enabled: true,
    volume: 0.7,
    outputDeviceId: '',
    repeatTicketOpened: true,
    events: {
        ticketOpened: {enabled: true, sound: 'alert'},
        ticketAssigned: {enabled: true, sound: 'chime'},
        ticketMessage: {enabled: true, sound: 'bubble'},
        permanenceStart: {enabled: true, sound: 'bell'},
        directCall: {enabled: true, sound: 'ringtone'},
        voiceJoin: {enabled: true, sound: 'rise'},
        voiceLeave: {enabled: true, sound: 'fall'},
        voiceMute: {enabled: true, sound: 'tick'},
        voiceUnmute: {enabled: true, sound: 'click'},
    },
};

/** How often the new écoute's sound comes back, and for how long at most. */
export const REPEAT_EVERY_MS = 15_000;
export const REPEAT_FOR_MS = 3 * 60_000;

/** Saved choices completed with the defaults: an unknown sound or a missing event falls back to them. */
export function mergeSoundPrefs(saved: unknown): SoundPrefs {
    const raw = (saved && typeof saved === 'object' ? saved : {}) as Partial<SoundPrefs> & { events?: Record<string, { enabled?: unknown; sound?: unknown }> };
    const events = {...DEFAULT_SOUND_PREFS.events};
    for (const id of Object.keys(events) as SoundEvent[]) {
        const e = raw.events?.[id];
        if (e && typeof e === 'object') {
            events[id] = {
                enabled: typeof e.enabled === 'boolean' ? e.enabled : events[id].enabled,
                sound: typeof e.sound === 'string' && e.sound in SOUNDS ? e.sound as SoundId : events[id].sound,
            };
        }
    }
    return {
        enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_SOUND_PREFS.enabled,
        volume: Math.min(1, Math.max(0, Number(raw.volume ?? DEFAULT_SOUND_PREFS.volume) || 0)),
        outputDeviceId: typeof raw.outputDeviceId === 'string' ? raw.outputDeviceId : '',
        repeatTicketOpened: typeof raw.repeatTicketOpened === 'boolean' ? raw.repeatTicketOpened : DEFAULT_SOUND_PREFS.repeatTicketOpened,
        events,
    };
}

export function readSoundPrefs(): SoundPrefs {
    if (typeof window === 'undefined') return DEFAULT_SOUND_PREFS;
    try {
        return mergeSoundPrefs(JSON.parse(localStorage.getItem(SOUND_PREFS_KEY) ?? '{}'));
    } catch {
        return DEFAULT_SOUND_PREFS;
    }
}

/** Changes some choices, keeping the others as saved. */
export function updateSoundPrefs(patch: Partial<SoundPrefs>): SoundPrefs {
    const next = {...readSoundPrefs(), ...patch};
    try {
        localStorage.setItem(SOUND_PREFS_KEY, JSON.stringify(next));
    } catch {
        // No storage (private browsing): for this visit only
    }
    return next;
}

/** The output the app's sounds go to: the system's, the calls' one, or a chosen device. */
export function soundOutput(prefs: SoundPrefs): string {
    return prefs.outputDeviceId === 'calls' ? readAudioPrefs().outputDeviceId : prefs.outputDeviceId;
}

let context: AudioContext | null = null;
let unlockInstalled = false;

/**
 * The shared audio context. Browsers keep it silent until the page has been clicked or typed in
 * once: the first such action wakes it, so later sounds (a new écoute) can play.
 */
function audioContext(): AudioContext | null {
    if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return null;
    context ??= new AudioContext();
    if (!unlockInstalled) {
        unlockInstalled = true;
        const unlock = () => {
            void context?.resume();
            if (context?.state === 'running') {
                window.removeEventListener('pointerdown', unlock, true);
                window.removeEventListener('keydown', unlock, true);
            }
        };
        window.addEventListener('pointerdown', unlock, true);
        window.addEventListener('keydown', unlock, true);
    }
    return context;
}

/** Plays a cue now, at `volume` (0 to 1), on `outputDeviceId` ('' for the system's output). */
export async function playCue(sound: SoundId, volume: number, outputDeviceId = ''): Promise<boolean> {
    const ctx = audioContext();
    const cue = SOUNDS[sound];
    if (!ctx || !cue || volume <= 0) return false;
    if (ctx.state !== 'running') await ctx.resume().catch(() => undefined);
    if (ctx.state !== 'running') return false;

    const master = ctx.createGain();
    master.gain.value = volume * 0.5 * (cue.level ?? 1);
    let element: HTMLAudioElement | null = null;
    if (outputDeviceId && 'setSinkId' in HTMLMediaElement.prototype) {
        // Another output than the system's: through an <audio> element, which can choose it
        const destination = ctx.createMediaStreamDestination();
        master.connect(destination);
        element = new Audio();
        element.srcObject = destination.stream;
        try {
            await (element as HTMLAudioElement & { setSinkId(id: string): Promise<void> }).setSinkId(outputDeviceId);
        } catch {
            // Unplugged since: the default output
        }
        void element.play().catch(() => undefined);
    } else {
        master.connect(ctx.destination);
    }

    const start = ctx.currentTime + 0.02;
    let end = start;
    for (const n of cue.notes) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = n.type ?? 'sine';
        osc.frequency.setValueAtTime(n.freq, start + n.at);
        if (n.glideTo) osc.frequency.exponentialRampToValueAtTime(n.glideTo, start + n.at + n.length);
        const peak = n.gain ?? 1;
        env.gain.setValueAtTime(0.0001, start + n.at);
        env.gain.exponentialRampToValueAtTime(peak, start + n.at + (n.attack ?? 0.012));
        env.gain.exponentialRampToValueAtTime(0.0001, start + n.at + n.length);
        osc.connect(env).connect(master);
        osc.start(start + n.at);
        osc.stop(start + n.at + n.length + 0.05);
        end = Math.max(end, start + n.at + n.length + 0.1);
    }
    window.setTimeout(() => {
        master.disconnect();
        if (element) element.srcObject = null;
    }, (end - ctx.currentTime) * 1000 + 200);
    return true;
}

/** Plays the sound chosen for an event, if sounds and that event are on. */
export function playEvent(event: SoundEvent): void {
    const prefs = readSoundPrefs();
    const choice = prefs.events[event];
    if (!prefs.enabled || !choice?.enabled) return;
    void playCue(choice.sound, prefs.volume, soundOutput(prefs));
}
