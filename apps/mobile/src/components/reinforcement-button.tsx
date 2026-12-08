import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton, TextButton } from '@/components/button';
import { colors } from '@/constants/colors';
import { api, ApiError } from '@/lib/api';
import { useEcoutes } from '@/lib/ecoutes';
import { formatTime } from '@/lib/format';

/** "Aucun appel à renfort pendant cette permanence", "Renfort appelé 2 fois pendant cette permanence (dernier à 21:15)" */
export function reinforcementSummary(calls: { count: number; lastAt: string | null }): string {
  if (calls.count === 0) return 'Aucun appel à renfort pendant cette permanence';
  const last = calls.lastAt ? ` (dernier à ${formatTime(calls.lastAt)})` : '';
  return `Renfort appelé ${calls.count} fois pendant cette permanence${last}`;
}

/**
 * For those who assign écoutes, during a permanence: calls for reinforcement, « Renfort classique »
 * (every volunteer who may take écoutes, is not there yet and accepts the calls gets a
 * notification) or « Renfort vocal » (only those who may take voice écoutes and said they are
 * available for one). Asked first; once every ten minutes per kind at most (the API says when the
 * next one is possible).
 *
 * How many calls the permanence already had shows under the button and in the question: the
 * managers keep to their own rule of thumb (two a day), the app does not enforce it.
 */
export function ReinforcementButton({ waiting, available }: { waiting: number; available: number }) {
  const { presence, refresh } = useEcoutes();
  const [busy, setBusy] = useState(false);
  const calls = presence?.reinforcement ?? null;

  const send = async (kind: 'classic' | 'voice') => {
    setBusy(true);
    try {
      const res = await api<{ sent: number }>('/v1/permanence/reinforcement', { method: 'POST', body: { kind } });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void refresh();
      Alert.alert(
        'Appel envoyé',
        res.sent === 0
          ? kind === 'voice'
            ? 'Personne n’a pu être prévenu : aucun bénévole absent ne s’est dit disponible pour un renfort vocal, ou ils ont mis en pause les appels.'
            : 'Personne n’a pu être prévenu : les bénévoles absents ont désactivé ou mis en pause les appels, ou n’ont pas l’application.'
          : `${res.sent} bénévole${res.sent > 1 ? 's ont' : ' a'} reçu l’appel${kind === 'voice' ? ' au renfort vocal' : ''}.`,
      );
    } catch (e) {
      const retryAt = e instanceof ApiError && e.status === 429 ? (e.data as { retryAt?: string } | null)?.retryAt : undefined;
      Alert.alert(
        'Appel non envoyé',
        e instanceof ApiError && e.status === 429
          ? `Un appel de ce type vient d’être envoyé pour cette permanence.${retryAt ? ` Le prochain sera possible à ${formatTime(retryAt)}.` : ' Réessayez dans quelques minutes.'}`
          : e instanceof ApiError && e.code === 'no_permanence' ? 'La permanence n’est plus en cours.' : 'Vérifiez votre connexion et réessayez.',
      );
    } finally {
      setBusy(false);
    }
  };

  const confirm = () => {
    const already = calls && calls.count > 0
      ? `Déjà ${calls.count} appel${calls.count > 1 ? 's' : ''} à renfort pendant cette permanence${calls.lastAt ? ` (le dernier à ${formatTime(calls.lastAt)})` : ''}.\n\n`
      : '';
    Alert.alert(
      'Appeler du renfort ?',
      `${already}${waiting ? `${waiting} écoute${waiting > 1 ? 's attendent' : ' attend'}, ` : ''}${available} bénévole${available > 1 ? 's' : ''} disponible${available > 1 ? 's' : ''}. Les bénévoles qui ne sont pas à la permanence recevront une notification leur demandant de la rejoindre.

Renfort vocal : seulement ceux qui peuvent prendre des écoutes vocales et se sont dits disponibles pour un renfort vocal.`,
      [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Renfort classique', onPress: () => void send('classic') },
        { text: 'Renfort vocal', onPress: () => void send('voice') },
      ],
    );
  };

  return (
    <View style={styles.wrap}>
      {/* Nobody free: the call is what the manager needs, in plain view; otherwise a quiet link */}
      {available === 0
        ? <PrimaryButton title="Appeler du renfort" onPress={confirm} loading={busy} />
        : <TextButton title={busy ? 'Envoi…' : 'Appeler du renfort'} onPress={confirm} />}
      {calls && <Text style={styles.count}>{reinforcementSummary(calls)}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 6,
  },
  count: {
    fontSize: 13,
    color: colors.secondaryLabel,
    textAlign: 'center',
  },
});
