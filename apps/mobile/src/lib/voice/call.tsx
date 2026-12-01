import * as Haptics from 'expo-haptics';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Platform } from 'react-native';
import RNCallKeep, { type AudioRoute } from 'react-native-callkeep';
import { RTCAudioSession } from 'react-native-webrtc';

import { api, getToken } from '@/lib/api';
import { useEcoutes } from '@/lib/ecoutes';
import { playEvent, setInCall } from '@/lib/sounds';
import { VoiceSession, type VoiceParticipant, type VoiceRoom, type VoiceStatus } from '@/lib/voice/session';

import { startCallService, stopCallService } from '../../../modules/call-service/src';

/**
 * The one call in progress, shown in iOS's own call interface (CallKit): the green pill and the
 * Dynamic Island, mute, hang up and audio output from the system, audio that goes on in the
 * background, and a phone call arriving handled like any other. On Android, a foreground service
 * (modules/call-service) keeps the microphone and the audio going in the background, with an
 * ongoing notification that brings the call back.
 *
 * Hanging up an écoute's call, from the app or the system, ends it for both: the écoute goes on in
 * text. A dropped connection only leaves: the call can be joined again.
 */

export interface ActiveCall {
  room: VoiceRoom;
  /** What the call interface shows: "Écoute n°42", "Permanence du soir" */
  title: string;
  status: VoiceStatus;
  participants: VoiceParticipant[];
  muted: boolean;
  /** The audio goes to the loudspeaker (otherwise the earpiece, or a headset) */
  speaker: boolean;
  /** When the call first connected, for the timer */
  connectedAt: number | null;
}

interface CallContextValue {
  call: ActiveCall | null;
  /** Joins a room; refused while another call is in progress. */
  start: (room: VoiceRoom, title: string) => Promise<boolean>;
  /** Hangs up (an écoute's call ends for both). */
  hangUp: () => void;
  setMuted: (muted: boolean) => void;
  setSpeaker: (on: boolean) => void;
  /** The outputs iOS offers now: iPhone, speaker, AirPods… */
  audioRoutes: () => Promise<AudioRoute[]>;
  setAudioRoute: (name: string) => void;
  /** Whether this room is the call in progress. */
  isIn: (room: VoiceRoom) => boolean;
}

const CallContext = createContext<CallContextValue>({
  call: null,
  start: async () => false,
  hangUp: () => undefined,
  setMuted: () => undefined,
  setSpeaker: () => undefined,
  audioRoutes: async () => [],
  setAudioRoute: () => undefined,
  isIn: () => false,
});

const useCallKit = Platform.OS === 'ios';

/** CallKit wants a UUID per call. */
function uuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

let callKitReady: Promise<unknown> | null = null;
function setupCallKit() {
  callKitReady ??= RNCallKeep.setup({
    ios: {
      appName: 'Solar',
      supportsVideo: false,
      maximumCallGroups: '1',
      maximumCallsPerCallGroup: '1',
      // Écoutes stay confidential: nothing in the phone's call history
      includesCallsInRecents: false,
    },
    android: {
      alertTitle: 'Autorisation',
      alertDescription: 'Solar a besoin de gérer ses appels.',
      cancelButton: 'Annuler',
      okButton: 'OK',
      additionalPermissions: [],
      selfManaged: true,
    },
  }).catch(e => {
    callKitReady = null;
    console.warn('[call] CallKit setup failed', e);
  });
  return callKitReady;
}

const sameRoom = (a: VoiceRoom, b: VoiceRoom) => a.type === b.type && a.channelId === b.channelId;

export function CallProvider({ children }: { children: ReactNode }) {
  const { refresh } = useEcoutes();
  const [call, setCall] = useState<ActiveCall | null>(null);
  const session = useRef<VoiceSession | null>(null);
  const callId = useRef<string | null>(null);

  /**
   * The call is over. `local`: hung up in the app (the system's interface is told); `system`: hung
   * up from the system's interface; `remote`: ended by the other side or the service; `failed`.
   */
  const finish = useCallback((reason: 'local' | 'system' | 'remote' | 'failed') => {
    const id = callId.current;
    const s = session.current;
    callId.current = null;
    session.current = null;
    setCall(null);
    if (s) playEvent('voiceLeave');
    setInCall(false);
    stopCallService();
    if (useCallKit && id && reason !== 'system') {
      // 1: failed, 2: remote ended. Ended here: endCall, which the system animates
      if (reason === 'local') RNCallKeep.endCall(id);
      else RNCallKeep.reportEndCallWithUUID(id, reason === 'failed' ? 1 : 2);
    }
    // Hung up on purpose: an écoute's call ends for the person too, back to text
    if (s && (reason === 'local' || reason === 'system') && s.room.type === 'ticket') {
      void api('/v1/voice/tickets/end', { body: { channelId: s.room.channelId } })
        .then(() => refresh())
        .catch(() => undefined);
    }
  }, [refresh]);

  /** Leaves the room without its own "ended" status being taken for the other side hanging up. */
  const leave = useCallback((reason: 'local' | 'system') => {
    const s = session.current;
    if (!s) return;
    finish(reason);
    s.leave();
  }, [finish]);

  const hangUp = useCallback(() => leave('local'), [leave]);

  const setMuted = useCallback((muted: boolean) => {
    const s = session.current;
    if (!s) return;
    if (s.muted !== muted) playEvent(muted ? 'voiceMute' : 'voiceUnmute');
    void s.setMuted(muted);
    setCall(c => (c ? { ...c, muted } : c));
    // The system's interface shows the same state
    if (useCallKit && callId.current) RNCallKeep.setMutedCall(callId.current, muted);
  }, []);

  const setSpeaker = useCallback((on: boolean) => {
    if (!callId.current) return;
    if (useCallKit) RNCallKeep.toggleAudioRouteSpeaker(callId.current, on);
    setCall(c => (c ? { ...c, speaker: on } : c));
  }, []);

  const audioRoutes = useCallback(async () => (useCallKit ? RNCallKeep.getAudioRoutes().catch(() => []) : []), []);

  const setAudioRoute = useCallback((name: string) => {
    if (useCallKit && callId.current) void RNCallKeep.setAudioRoute(callId.current, name).catch(() => undefined);
  }, []);

  // What the system's call interface asks: hang up, mute, another output; and when audio may flow
  useEffect(() => {
    if (!useCallKit) return;
    void setupCallKit();
    RNCallKeep.addEventListener('endCall', ({ callUUID }) => {
      if (callUUID === callId.current) leave('system');
    });
    RNCallKeep.addEventListener('didPerformSetMutedCallAction', ({ muted, callUUID }) => {
      if (callUUID !== callId.current || !session.current || session.current.muted === muted) return;
      playEvent(muted ? 'voiceMute' : 'voiceUnmute');
      void session.current.setMuted(muted);
      setCall(c => (c ? { ...c, muted } : c));
    });
    RNCallKeep.addEventListener('didChangeAudioRoute', ({ output }) => {
      const speaker = /speaker/i.test(output ?? '');
      setCall(c => (c && c.speaker !== speaker ? { ...c, speaker } : c));
    });
    RNCallKeep.addEventListener('didActivateAudioSession', () => RTCAudioSession.audioSessionDidActivate());
    RNCallKeep.addEventListener('didDeactivateAudioSession', () => RTCAudioSession.audioSessionDidDeactivate());
    return () => {
      RNCallKeep.removeEventListener('endCall');
      RNCallKeep.removeEventListener('didPerformSetMutedCallAction');
      RNCallKeep.removeEventListener('didChangeAudioRoute');
      RNCallKeep.removeEventListener('didActivateAudioSession');
      RNCallKeep.removeEventListener('didDeactivateAudioSession');
    };
  }, [leave]);

  // Signing out hangs up
  useEffect(() => () => {
    const s = session.current;
    const id = callId.current;
    if (useCallKit && id) RNCallKeep.endCall(id);
    s?.leave();
    stopCallService();
  }, []);

  const start = useCallback(async (room: VoiceRoom, title: string) => {
    if (session.current) {
      if (sameRoom(session.current.room, room)) return true;
      Alert.alert('Un appel est déjà en cours', 'Raccrochez-le avant d’en rejoindre un autre.');
      return false;
    }
    const id = uuid();
    callId.current = id;
    let connectedOnce = false;
    /** Who else is in the call, for the sounds of arrivals and departures. */
    let others: Set<string> | null = null;
    setInCall(true);
    const s = new VoiceSession(
      room,
      async () => {
        const jwt = await getToken();
        if (!jwt) throw new Error('session_ended');
        return jwt;
      },
      {
        onStatus: (status, error) => {
          if (session.current !== s) return;
          if (status === 'ended' || status === 'error') {
            if (status === 'error' && error) Alert.alert('Appel impossible', error);
            finish(status === 'error' ? 'failed' : 'remote');
            return;
          }
          const firstConnection = status === 'connected' && !connectedOnce;
          if (firstConnection) {
            connectedOnce = true;
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            playEvent('voiceJoin');
            // Once the microphone is ours (Android refuses a microphone service before)
            startCallService(title, 'Appel en cours · touchez pour y revenir');
            if (useCallKit) RNCallKeep.reportConnectedOutgoingCallWithUUID(id);
          }
          setCall(c => (c ? { ...c, status, connectedAt: firstConnection ? Date.now() : c.connectedAt } : c));
        },
        onParticipants: participants => {
          if (session.current !== s) return;
          setCall(c => (c ? { ...c, participants } : c));
          // The first list is who was already there: no sound for them
          const present = new Set(participants.map(p => p.peerId));
          if (others) {
            if ([...present].some(id => !others!.has(id))) playEvent('voiceJoin');
            else if ([...others].some(id => !present.has(id))) playEvent('voiceLeave');
          }
          others = present;
        },
      },
    );
    session.current = s;
    setCall({ room, title, status: 'connecting', participants: [], muted: false, speaker: false, connectedAt: null });

    if (useCallKit) {
      await setupCallKit();
      // An outgoing call in the system's interface: its name is what the pill and lock screen show
      RNCallKeep.startCall(id, title, title, 'generic', false);
      RNCallKeep.reportConnectingOutgoingCallWithUUID(id);
    }
    void s.start();
    return true;
  }, [finish]);

  const isIn = useCallback((room: VoiceRoom) => !!call && sameRoom(call.room, room), [call]);

  const value = useMemo(
    () => ({ call, start, hangUp, setMuted, setSpeaker, audioRoutes, setAudioRoute, isIn }),
    [call, start, hangUp, setMuted, setSpeaker, audioRoutes, setAudioRoute, isIn],
  );
  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}

export const useCall = () => useContext(CallContext);
