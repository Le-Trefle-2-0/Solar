import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

/**
 * Android only: keeps a call's microphone and audio going while Solar is in the background, with an
 * ongoing "call in progress" notification (android/…/CallForegroundService.kt). iOS has CallKit for
 * this; elsewhere these do nothing.
 */
type CallServiceModule = {
  start(title: string, text: string): boolean;
  stop(): void;
};

const native = Platform.OS === 'android' ? requireOptionalNativeModule<CallServiceModule>('CallService') : null;

export function startCallService(title: string, text: string): boolean {
  return native?.start(title, text) ?? false;
}

export function stopCallService(): void {
  native?.stop();
}
