import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { api } from '@/lib/api';

/**
 * The buttons under a notice (the API names the category: apps/api/src/lib/push.ts):
 * - a message in my écoute: answer from the notice, or mark it read;
 * - an écoute waiting: open its assignment;
 * - a transmission to write: open the form;
 * - a call for reinforcement: join the permanence.
 * Answering and marking read run without opening Solar. Elsewhere the app opens on the screen.
 */

export const ACTION_REPLY = 'reply';
export const ACTION_READ = 'read';
export const ACTION_ASSIGN = 'assign';
export const ACTION_WRITE = 'write-transmission';
export const ACTION_JOIN = 'join-permanence';

/** Registers the categories with the system. Done at each launch: harmless when unchanged. */
export async function registerNotificationCategories() {
  await Notifications.setNotificationCategoryAsync('ticket-message', [
    {
      identifier: ACTION_REPLY,
      buttonTitle: 'Répondre',
      textInput: { submitButtonTitle: 'Envoyer', placeholder: 'Votre réponse' },
      // The phone is unlocked first: the reply leaves as this volunteer
      options: { opensAppToForeground: false, isAuthenticationRequired: true },
    },
    {
      identifier: ACTION_READ,
      buttonTitle: 'Marquer comme lu',
      options: { opensAppToForeground: false, isAuthenticationRequired: true },
    },
  ]);
  await Notifications.setNotificationCategoryAsync('ticket-waiting', [
    { identifier: ACTION_ASSIGN, buttonTitle: 'Attribuer…', options: { opensAppToForeground: true } },
  ]);
  await Notifications.setNotificationCategoryAsync('transmission', [
    { identifier: ACTION_WRITE, buttonTitle: 'Rédiger', options: { opensAppToForeground: true } },
  ]);
  await Notifications.setNotificationCategoryAsync('reinforcement', [
    { identifier: ACTION_JOIN, buttonTitle: 'Rejoindre la permanence', options: { opensAppToForeground: true } },
  ]);
}

type ResponseData = { kind?: string; channelId?: string };

const handled = new Set<string>();

/**
 * Runs an action that needs no screen: true when handled. The notice goes away once done, or is
 * replaced by one saying the reply was not sent.
 */
export async function runBackgroundAction(response: Notifications.NotificationResponse): Promise<boolean> {
  const action = response.actionIdentifier;
  if (action !== ACTION_REPLY && action !== ACTION_READ) return false;
  const data = response.notification.request.content.data as ResponseData | undefined;
  const channelId = data?.channelId;
  if (!channelId) return true;
  const notificationId = response.notification.request.identifier;
  // On Android, a backgrounded app gets the action twice (its task and its listener): once is enough
  const handledKey = `${notificationId}:${action}`;
  if (handled.has(handledKey)) return true;
  handled.add(handledKey);
  try {
    if (action === ACTION_REPLY) {
      const content = response.userText?.trim();
      if (content) await api('/v1/messages', { body: { channelId, content } });
    }
    await api(`/v1/channel/${encodeURIComponent(channelId)}/read`, { method: 'POST', body: {} });
    await Notifications.dismissNotificationAsync(notificationId).catch(() => undefined);
  } catch {
    if (action === ACTION_REPLY) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: 'Réponse non envoyée',
          body: 'Ouvrez l’écoute pour réessayer.',
          data: { kind: 'ticket', channelId },
        },
        trigger: null,
      }).catch(() => undefined);
    }
  }
  return true;
}

// Android, app closed: the system starts Solar's JavaScript without a screen and runs this task.
// Defined at the top of a module the entry file loads first (index.ts). On iOS, the system
// launches the app in the background and the listener in notifications.tsx handles it.
export const NOTIFICATION_TASK = 'solar-notification-actions';

TaskManager.defineTask<Notifications.NotificationTaskPayload>(NOTIFICATION_TASK, async ({ data }) => {
  if (data && 'actionIdentifier' in data) await runBackgroundAction(data);
  return Notifications.BackgroundNotificationTaskResult.NoData;
});

if (Platform.OS === 'android') {
  Notifications.registerTaskAsync(NOTIFICATION_TASK).catch(e => console.warn('[push] task', e));
}
