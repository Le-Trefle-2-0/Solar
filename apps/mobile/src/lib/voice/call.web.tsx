import type { ReactNode } from 'react';

import type { ActiveCall } from './call';

/**
 * No calls on the web: WebRTC and CallKit are native here (react-native-webrtc, callkeep), and
 * cannot even load in a browser. The screens see no call and cannot start one.
 */
export function CallProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

const none = {
  call: null as ActiveCall | null,
  start: async () => false,
  hangUp: () => undefined,
  setMuted: () => undefined,
  setSpeaker: () => undefined,
  audioRoutes: async () => [],
  setAudioRoute: () => undefined,
  isIn: () => false,
};

export const useCall = () => none;
