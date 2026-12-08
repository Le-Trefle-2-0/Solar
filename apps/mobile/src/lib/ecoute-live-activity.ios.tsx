import type { LiveActivity } from 'expo-widgets';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { useEcoutes } from '@/lib/ecoutes';
import { ecouteTitle } from '@/lib/format';
import EcouteActivity, { type EcouteActivityProps } from '@/widgets/ecoute-activity';

/**
 * Keeps the volunteer's écoute in progress on the lock screen and in the Dynamic Island: the most
 * recent of theirs, with a timer, started when they have one and ended when they have none. With
 * several, it names the latest and counts the others. Renders nothing.
 */
export function EcouteLiveActivity() {
  const { mine } = useEcoutes();
  const current = useRef<LiveActivity<EcouteActivityProps> | null>(null);

  const latest = mine[0];
  const props: EcouteActivityProps | null = Platform.OS === 'ios' && latest
    ? {
      title: ecouteTitle(latest.id),
      since: new Date(latest.createdAt).getTime(),
      voice: !!latest.voice,
      others: mine.length - 1,
    }
    : null;
  const key = props ? JSON.stringify(props) : null;

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    void (async () => {
      try {
        // One activity: the one left by a previous launch is taken up again
        current.current ??= EcouteActivity.getInstances()[0] ?? null;
        if (!props) {
          if (current.current) await current.current.end('immediate');
          current.current = null;
          return;
        }
        if (current.current) await current.current.update(props);
        else current.current = EcouteActivity.start(props, latest?.channelId ? `solar:///ecoute/${latest.channelId}` : 'solar:///');
      } catch (e) {
        // Live Activities turned off for Solar in the iOS settings, or an older iOS
        console.warn('[ecoute activity]', e);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Signed out: the écoutes are no longer this phone's to show
  useEffect(() => () => {
    void current.current?.end('immediate').catch(() => undefined);
    current.current = null;
  }, []);

  return null;
}
