import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { AppState } from 'react-native';

/**
 * The app's sounds, the same as on the website and the desktop app (apps/web/lib/sounds.ts),
 * rendered into files by scripts/render-sounds.mjs. There is nothing to set: the phone's ringer
 * switch and volume decide, and a sound only plays while Solar is open (closed, the push
 * notification rings instead).
 */

export type SoundId = 'chime' | 'bell' | 'bubble' | 'alert' | 'rise' | 'fall' | 'click' | 'tick';

const FILES: Record<SoundId, number> = {
  chime: require('../../assets/sounds/chime.wav'),
  bell: require('../../assets/sounds/bell.wav'),
  bubble: require('../../assets/sounds/bubble.wav'),
  alert: require('../../assets/sounds/alert.wav'),
  rise: require('../../assets/sounds/rise.wav'),
  fall: require('../../assets/sounds/fall.wav'),
  click: require('../../assets/sounds/click.wav'),
  tick: require('../../assets/sounds/tick.wav'),
};

export type SoundEvent = 'ticketOpened' | 'ticketAssigned' | 'ticketMessage' | 'permanenceStart' | 'voiceJoin' | 'voiceLeave' | 'voiceMute' | 'voiceUnmute';

/** Each moment's sound, as the website's defaults; in this order in Paramètres > Sons. */
export const SOUND_EVENTS: { id: SoundEvent; label: string; sound: SoundId }[] = [
  { id: 'ticketOpened', label: 'Nouvelle écoute en attente', sound: 'alert' },
  { id: 'ticketAssigned', label: 'Écoute attribuée', sound: 'chime' },
  { id: 'ticketMessage', label: 'Message dans une de vos écoutes', sound: 'bubble' },
  { id: 'permanenceStart', label: 'Début de permanence', sound: 'bell' },
  { id: 'voiceJoin', label: 'Quelqu’un rejoint l’appel', sound: 'rise' },
  { id: 'voiceLeave', label: 'Quelqu’un quitte l’appel', sound: 'fall' },
  { id: 'voiceMute', label: 'Micro coupé', sound: 'tick' },
  { id: 'voiceUnmute', label: 'Micro réactivé', sound: 'click' },
];

/** How often the new écoute's sound comes back, and for how long at most (as on the website). */
export const REPEAT_EVERY_MS = 15_000;
export const REPEAT_FOR_MS = 3 * 60_000;

const players = new Map<SoundId, AudioPlayer>();
let inCall = false;
/** The mode for sounds outside a call is to set (again) before the next one. */
let modeToSet = true;

/**
 * During a call the audio session belongs to the call (CallKit and WebRTC): the sounds play in it
 * as it is, and the session stays active after them (`keepAudioSessionActive`), otherwise a sound
 * ending would cut the call's audio. Outside a call: mixed with the phone's music, and silent when
 * the ringer switch is off.
 */
export function setInCall(value: boolean) {
  if (inCall && !value) modeToSet = true;
  inCall = value;
}

function player(sound: SoundId): AudioPlayer {
  let p = players.get(sound);
  if (!p) {
    p = createAudioPlayer(FILES[sound], { keepAudioSessionActive: true });
    players.set(sound, p);
  }
  return p;
}

/** Plays a sound now, while the app is open. */
export async function playSound(sound: SoundId): Promise<void> {
  if (AppState.currentState !== 'active' && !inCall) return;
  try {
    if (!inCall && modeToSet) {
      await setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false });
      modeToSet = false;
    }
    const p = player(sound);
    await p.seekTo(0);
    p.play();
  } catch (e) {
    console.warn('[sounds] not played', sound, e);
  }
}

/** Plays the sound of an event. */
export function playEvent(event: SoundEvent): void {
  const choice = SOUND_EVENTS.find(e => e.id === event);
  if (choice) void playSound(choice.sound);
}
