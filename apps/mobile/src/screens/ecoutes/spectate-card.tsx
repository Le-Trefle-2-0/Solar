import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton, TextButton } from '@/components/button';
import { colors, SOLAR_GREEN } from '@/constants/colors';
import { api, ApiError } from '@/lib/api';
import { useSocketEvent } from '@/lib/socket';

interface SpectateRequest {
  id: string;
  status: 'pending' | 'approved' | string;
  user: { id: string; name: string };
  createdAt: string;
  ticket: { channelId: string; reference: string } | null;
}

/** GET /v1/permanence/spectate */
interface SpectateState {
  permanence: { id: string; channelId: string } | null;
  me: { canRequest: boolean; request: SpectateRequest | null };
  /** For the active managers: the requests, and how many écoutes are open */
  manage: {
    requests: SpectateRequest[];
    openTickets?: number;
  } | null;
}

const ERRORS: Record<string, string> = {
  no_permanence: "Aucune permanence n'est en cours.",
  already_requested: 'Vous avez déjà une demande en cours.',
  not_allowed: "Cette personne n'a plus le droit d'observer.",
  not_pending: 'Cette demande a déjà été traitée.',
};
const why = (e: unknown) => (e instanceof ApiError && e.code && ERRORS[e.code]) || 'Réessayez dans un instant.';

/**
 * Watch mode, for volunteers in training (#335): they ask during a permanence, the active manager
 * approves once, and they follow every open écoute of the permanence read-only (in the list of
 * écoutes) until they stop or it ends. The permanence's chat says so, not the écoutes. The active
 * managers see the requests and the trainees observing here.
 */
export function SpectateCard() {
  const router = useRouter();
  const [state, setState] = useState<SpectateState | null>(null);

  const load = useCallback(() => {
    api<SpectateState>('/v1/permanence/spectate').then(setState).catch(() => undefined);
  }, []);

  useEffect(load, [load]);
  useSocketEvent('spectateUpdate', load);

  const run = async (task: () => Promise<unknown>, failure: string) => {
    try {
      await task();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      load();
    } catch (e) {
      Alert.alert(failure, why(e));
    }
  };

  if (!state?.permanence) return null;
  const { me, manage } = state;
  const mine = me.request;
  const pending = manage?.requests.filter(r => r.status === 'pending') ?? [];
  const observing = manage?.requests.filter(r => r.status === 'approved') ?? [];
  if (!me.canRequest && !manage) return null;
  if (!me.canRequest && pending.length === 0 && observing.length === 0) return null;

  const approve = (r: SpectateRequest) => void run(
    () => api(`/v1/permanence/spectate/${encodeURIComponent(r.id)}/approve`, { body: {} }),
    'Demande non acceptée',
  );

  const end = (r: SpectateRequest, failure: string) =>
    run(() => api(`/v1/permanence/spectate/${encodeURIComponent(r.id)}/end`, { body: {} }), failure);

  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>Observation d’écoutes</Text>

      {me.canRequest && (
        mine?.status === 'approved' && !mine.ticket ? (
          <View style={styles.block}>
            <Text style={styles.observeText}>Vous observez les écoutes</Text>
            <Text style={styles.text}>Les écoutes ouvertes de la permanence sont dans la liste, en lecture seule.</Text>
            <TextButton title="Arrêter d’observer" onPress={() => void end(mine, 'Impossible d’arrêter')} destructive />
          </View>
        ) : mine?.status === 'approved' && mine.ticket ? (
          <View style={styles.block}>
            <Pressable
              onPress={() => router.push({ pathname: '/ecoute/[channelId]', params: { channelId: mine.ticket!.channelId } })}
              accessibilityRole="button"
              style={({ pressed }) => [styles.observe, pressed && { opacity: 0.7 }]}>
              <Text style={styles.observeText}>Observer l’écoute n°{mine.ticket.reference}</Text>
              <Text style={styles.text}>En lecture seule</Text>
            </Pressable>
            <TextButton title="Arrêter d’observer" onPress={() => void end(mine, 'Impossible d’arrêter')} destructive />
          </View>
        ) : mine?.status === 'pending' ? (
          <View style={styles.block}>
            <Text style={styles.text}>Demande envoyée au responsable de la permanence.</Text>
            <TextButton title="Annuler ma demande" onPress={() => void end(mine, 'Impossible d’annuler')} destructive />
          </View>
        ) : (
          <View style={styles.block}>
            <Text style={styles.text}>En formation, vous pouvez suivre les écoutes ouvertes de la permanence, en lecture seule.</Text>
            <PrimaryButton
              title="Demander à observer"
              onPress={() => void run(
                () => api('/v1/permanence/spectate', { body: { channelId: state.permanence!.channelId } }),
                'Demande non envoyée',
              )}
            />
          </View>
        )
      )}

      {pending.map(r => (
        <View key={r.id} style={styles.row}>
          <Text style={styles.name} numberOfLines={1}>{r.user.name} demande à observer</Text>
          <TextButton title="Refuser" onPress={() => void run(() => api(`/v1/permanence/spectate/${encodeURIComponent(r.id)}/refuse`, { body: {} }), 'Demande non refusée')} destructive />
          <Pressable onPress={() => approve(r)} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.accept}>Accepter</Text>
          </Pressable>
        </View>
      ))}

      {observing.map(r => (
        <View key={r.id} style={styles.row}>
          <Text style={styles.name} numberOfLines={1}>
            {r.ticket ? `${r.user.name} observe l’écoute n°${r.ticket.reference}` : `${r.user.name} observe les écoutes`}
          </Text>
          <TextButton title="Arrêter" onPress={() => void end(r, 'Impossible d’arrêter')} destructive />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginBottom: 24,
    padding: 16,
    gap: 8,
    backgroundColor: colors.card,
    borderRadius: 16,
    borderCurve: 'continuous',
  },
  eyebrow: {
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
    color: colors.success,
  },
  block: {
    gap: 8,
  },
  text: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.secondaryLabel,
  },
  observe: {
    padding: 12,
    borderRadius: 12,
    borderCurve: 'continuous',
    backgroundColor: colors.background,
  },
  observeText: {
    fontSize: 17,
    fontWeight: '600',
    color: SOLAR_GREEN,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 36,
  },
  name: {
    flex: 1,
    fontSize: 15,
    color: colors.label,
  },
  accept: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.success,
  },
});
