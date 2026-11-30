import { useFocusEffect } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { Stack } from 'expo-router/stack';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Conversation } from '@/components/conversation';
import { colors } from '@/constants/colors';
import { api } from '@/lib/api';
import { formatRange, formatShortDay } from '@/lib/format';
import { useSocketEvent } from '@/lib/socket';
import { PermanenceVoice } from '@/screens/permanence/voice-strip';

/** GET /v1/permanence/chat */
interface ChatPermanence {
  id: string;
  title: string;
  channelId: string;
  start: string;
  end: string;
  state: 'current' | 'ended' | 'upcoming';
}

const STATE: Record<ChatPermanence['state'], string> = {
  current: 'En cours',
  ended: 'Terminée',
  upcoming: 'À venir',
};

/**
 * The team's conversation during a permanence, like the website's chat: the permanence running,
 * else the one that ended less than two hours ago, else the next one.
 */
export function PermanenceChat() {
  const headerHeight = useHeaderHeight();
  // undefined: loading; null: no permanence
  const [permanence, setPermanence] = useState<ChatPermanence | null | undefined>(undefined);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    api<{ permanence: ChatPermanence | null }>('/v1/permanence/chat')
      .then(res => {
        // Same permanence: keep the object, so the conversation is not reloaded
        setPermanence(prev => (prev && res.permanence && prev.id === res.permanence.id && prev.state === res.permanence.state ? prev : res.permanence));
        setError(false);
      })
      .catch(() => setError(true));
  }, []);

  // Each time the tab is shown, and when a permanence's presence changes (it may have started)
  useFocusEffect(load);
  useSocketEvent('presenceUpdate', load);

  const subtitle = permanence
    ? `${STATE[permanence.state]} · ${permanence.state === 'current' ? '' : `${formatShortDay(permanence.start)}, `}${formatRange(permanence.start, permanence.end)}`
    : null;

  return (
    <View style={[styles.screen, { paddingTop: headerHeight }]}>
      <Stack.Screen
        options={{
          headerTitle: () => (
            <View style={styles.headerTitle} accessible accessibilityRole="header">
              <Text style={styles.headerTitleText} numberOfLines={1}>{permanence?.title ?? 'Permanence'}</Text>
              {subtitle && <Text style={styles.headerSubtitle} numberOfLines={1}>{subtitle}</Text>}
            </View>
          ),
        }}
      />
      {permanence ? (
        <Conversation
          key={permanence.channelId}
          channelId={permanence.channelId}
          writable
          aboveTabBar
          emptyText="Aucun message dans cette permanence pour le moment."
          banner={<PermanenceVoice channelId={permanence.channelId} title={permanence.title} />}
        />
      ) : error && permanence === undefined ? (
        <View style={styles.center}>
          <Text style={styles.muted}>Impossible de charger la permanence.</Text>
          <Pressable onPress={load} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.retry}>Réessayer</Text>
          </Pressable>
        </View>
      ) : permanence === null ? (
        <View style={styles.center}>
          <Text style={styles.muted}>Aucune permanence en cours ni programmée.</Text>
        </View>
      ) : (
        <View style={styles.center}><ActivityIndicator /></View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  headerTitle: {
    alignItems: 'center',
    maxWidth: 260,
  },
  headerTitleText: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.label,
  },
  headerSubtitle: {
    fontSize: 12,
    color: colors.secondaryLabel,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 12,
  },
  muted: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.secondaryLabel,
    textAlign: 'center',
  },
  retry: {
    fontSize: 17,
    color: colors.success,
  },
});
