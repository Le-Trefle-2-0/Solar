import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { api } from '@/lib/api';

/**
 * Push notifications: the same notices as the desktop app (a message in one of my écoutes, an
 * écoute assigned to me, a new écoute waiting for managers on duty, a permanence about to start),
 * sent by the API through Expo. Which ones arrive is set in Solar's settings on the website.
 */

/** What the API puts in a notice (apps/api/src/lib/push.ts). */
type NoticeData = { kind: 'ticket'; channelId: string } | { kind: 'permanence'; eventId: string } | { kind: 'spectate' };

// While the app is open, it shows things itself: no banner over it, as on the desktop
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: false,
    shouldShowList: false,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/** This phone's token, once registered: signing out removes it from the server. */
let registeredToken: string | null = null;

async function register() {
  // A simulator has no push token
  if (!Device.isDevice) return;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Solar',
      importance: AndroidImportance.HIGH,
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  // Asked once: after a refusal, it is changed in the system's settings
  if (status === 'undetermined') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  await api('/v1/notifications/devices', { body: { token, platform: Platform.OS === 'ios' ? 'ios' : 'android' } });
  registeredToken = token;
}

/** Before signing out: this phone no longer receives the account's notifications. */
export async function unregisterPush() {
  const token = registeredToken;
  if (!token) return;
  registeredToken = null;
  await api('/v1/notifications/devices', { method: 'DELETE', body: { token } }).catch(() => undefined);
}

/** Where a tapped notice leads. */
function useOpenTapped() {
  const router = useRouter();
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const data = response?.notification.request.content.data as NoticeData | undefined;
    if (!data) return;
    if (data.kind === 'ticket' && data.channelId) router.push({ pathname: '/ecoute/[channelId]', params: { channelId: data.channelId } });
    else if (data.kind === 'permanence') router.navigate('/permanence-chat');
    else if (data.kind === 'spectate') router.navigate('/');
    // Handled: coming back to the app later does not open it again
    void Notifications.clearLastNotificationResponseAsync();
  }, [response, router]);
}

/** Registers this phone for the signed-in volunteer, and opens what a tapped notice is about. Renders nothing. */
export function PushNotifications() {
  useEffect(() => {
    register().catch(e => console.warn('[push] registration failed', e));
  }, []);
  useOpenTapped();
  return null;
}
