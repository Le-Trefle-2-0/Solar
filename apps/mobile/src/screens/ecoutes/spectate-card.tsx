import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActionSheetIOS, Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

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
  manage: {
    requests: SpectateRequest[];
    tickets: { id: number; reference: string; channelId: string; volunteer: string; observers: number }[];
  } | null;
}

const ERRORS: Record<string, string> = {
  no_permanence: "Aucune permanence n'est en cours.",
  already_requested: 'Vous avez déjà une demande en cours.',
  ticket_not_ongoing: "Cette écoute n'est plus en cours.",
  own_ticket: 'Cette personne suit déjà cette écoute.',
  not_allowed: "Cette personne n'a plus le droit d'observer.",
  not_pending: 'Cette demande a déjà été traitée.',
};
const why = (e: unknown) => (e instanceof ApiError && e.code && ERRORS[e.code]) || 'Réessayez dans un instant.';

/**
 * Observing an écoute, for volunteers in training: they ask during a permanence, a manager picks
 * the écoute (its volunteer and the person are not asked), and they follow it read-only. Managers
 * see the requests and the observations in progress here.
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

  const approve = (r: SpectateRequest) => {
    const tickets = manage?.tickets ?? [];
    if (!tickets.length) {
      Alert.alert('Aucune écoute en cours', 'Une écoute doit être en cours avec un·e bénévole pour être observée.');
      return;
    }
    const decide = (i: number) => void run(
      () => api(`/v1/permanence/spectate/${encodeURIComponent(r.id)}/approve`, { body: { ticketId: tickets[i].id } }),
      'Demande non acceptée',
    );
    const labels = tickets.map(t => `Écoute n°${t.reference} · ${t.volunteer}${t.observers ? ` (${t.observers} observe)` : ''}`);
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: `Quelle écoute ${r.user.name} observe ?`, options: [...labels, 'Annuler'], cancelButtonIndex: labels.length },
        i => {
          if (i < labels.length) decide(i);
        },
      );
    } else {
      Alert.alert('Quelle écoute ?', undefined, [...labels.slice(0, 3).map((l, i) => ({ text: l, onPress: () => decide(i) })), { text: 'Annuler', style: 'cancel' as const }]);
    }
  };

  const end = (r: SpectateRequest, failure: string) =>
    run(() => api(`/v1/permanence/spectate/${encodeURIComponent(r.id)}/end`, { body: {} }), failure);

  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>Observation d’écoutes</Text>

      {me.canRequest && (
        mine?.status === 'approved' && mine.ticket ? (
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
            <Text style={styles.text}>Demande envoyée : un·e responsable choisit l’écoute que vous observerez.</Text>
            <TextButton title="Annuler ma demande" onPress={() => void end(mine, 'Impossible d’annuler')} destructive />
          </View>
        ) : (
          <View style={styles.block}>
            <Text style={styles.text}>En formation, vous pouvez suivre une écoute en cours, en lecture seule.</Text>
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
            <Text style={styles.accept}>Choisir l’écoute</Text>
          </Pressable>
        </View>
      ))}

      {observing.map(r => (
        <View key={r.id} style={styles.row}>
          <Text style={styles.name} numberOfLines={1}>{r.user.name} observe l’écoute n°{r.ticket?.reference ?? '?'}</Text>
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
