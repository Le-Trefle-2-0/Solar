import type { EventSubscription } from 'expo';
import type { LiveActivity } from 'expo-widgets';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { api } from '@/lib/api';
import { useEcoutes } from '@/lib/ecoutes';
import { formatTime } from '@/lib/format';
import { useSession } from '@/lib/session';
import PermanenceActivity, { type PermanenceActivityProps } from '@/widgets/permanence-activity';

/** After this, iOS shows the figures as old. The server refreshes them sooner, even with the app closed. */
const STALE_MS = 30 * 60 * 1000;

/**
 * Keeps the permanence's Live Activity in step: shown to those who assign écoutes while they are
 * present in a permanence in progress, updated whenever the app learns something new, ended when
 * they leave or the permanence ends. Its push token goes to the server, which keeps it current and
 * ends it while the app is closed. Renders nothing.
 */
export function PermanenceLiveActivity() {
  const { can } = useSession();
  const { presence, waiting } = useEcoutes();
  const current = useRef<LiveActivity<PermanenceActivityProps> | null>(null);
  const tokenSub = useRef<EventSubscription | null>(null);
  const sentToken = useRef<string | null>(null);
  const manager = can('tickets.attribute');

  const permanence = presence?.permanence ?? null;
  const present = !!presence?.me.present;
  const team = presence?.team;
  const props: PermanenceActivityProps | null = Platform.OS === 'ios' && manager && present && permanence
    ? {
      title: permanence.title,
      endsAt: formatTime(permanence.end),
      waiting: waiting.length,
      available: team?.present.filter(p => p.status === 'available').length ?? 0,
      inTicket: team?.present.filter(p => p.status === 'in_ticket').length ?? 0,
      updatedAt: formatTime(new Date()),
    }
    : null;
  const key = props ? JSON.stringify({ ...props, updatedAt: undefined }) : null;

  /** The server learns the activity's token (once per token: iOS may renew it). */
  const sendToken = (token: string | null) => {
    if (!token || token === sentToken.current) return;
    sentToken.current = token;
    api('/v1/permanence/live-activity', { body: { token } }).catch(e => {
      sentToken.current = null;
      console.warn('[live activity] token', e);
    });
  };

  const follow = (activity: LiveActivity<PermanenceActivityProps>) => {
    tokenSub.current?.remove();
    tokenSub.current = activity.addPushTokenListener(e => sendToken(e.pushToken));
    activity.getPushToken().then(sendToken).catch(() => undefined);
  };

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    void (async () => {
      try {
        // One activity: the one left by a previous launch is taken up again
        if (!current.current) {
          current.current = PermanenceActivity.getInstances()[0] ?? null;
          if (current.current) follow(current.current);
        }
        if (!props) {
          if (current.current) await current.current.end('immediate');
          current.current = null;
          tokenSub.current?.remove();
          tokenSub.current = null;
          // Ended here: the server has nothing more to push to it
          const token = sentToken.current;
          sentToken.current = null;
          if (token) api('/v1/permanence/live-activity', { method: 'DELETE', body: { token } }).catch(() => undefined);
          return;
        }
        const stale = new Date(Date.now() + STALE_MS);
        if (current.current) {
          await current.current.update(props, stale);
        } else {
          current.current = PermanenceActivity.start(props, 'solar:///', stale);
          follow(current.current);
        }
      } catch (e) {
        // Live Activities turned off for Solar in the iOS settings, or an older iOS
        console.warn('[live activity]', e);
      }
    })();
    // Only when the figures change: the time alone is not news
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => () => tokenSub.current?.remove(), []);

  return null;
}
