import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton, TextButton } from '@/components/button';
import { ReinforcementButton } from '@/components/reinforcement-button';
import { colors } from '@/constants/colors';
import { api, ApiError } from '@/lib/api';
import { useEcoutes } from '@/lib/ecoutes';
import { formatRange } from '@/lib/format';
import { ReceptionSwitch } from '@/screens/ecoutes/reception-switch';

const LEAVE_ERRORS: Record<string, string> = {
  in_ticket: "Terminez d'abord votre écoute en cours.",
  no_permanence: "La permanence n'est plus en cours.",
};

/**
 * The permanence in progress: join it to receive écoutes ("Rejoindre la permanence"), or leave it.
 * Everyone sees who runs it, its active manager (#334); a manager present takes the role when
 * nobody holds it, or as a second one. The active managers also see who is there.
 */
export function PresenceCard() {
  const { presence, waiting, refresh } = useEcoutes();
  const [busy, setBusy] = useState(false);

  if (!presence) return null;
  const { permanence, me, team } = presence;

  if (!permanence) {
    return (
      <View style={styles.card}>
        <Text style={styles.title}>Aucune permanence en cours</Text>
        <Text style={styles.text}>Les écoutes s’ouvrent pendant les permanences. Retrouvez les prochaines dans le planning.</Text>
      </View>
    );
  }

  const act = async (action: 'join' | 'leave') => {
    setBusy(true);
    try {
      await api(`/v1/permanence/${action}`, { method: 'POST', body: {} });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await refresh();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      Alert.alert(action === 'join' ? 'Impossible de rejoindre' : 'Impossible de quitter', (code && LEAVE_ERRORS[code]) ?? 'Réessayez dans un instant.');
    } finally {
      setBusy(false);
    }
  };

  const manage = async (action: 'take' | 'release') => {
    setBusy(true);
    try {
      await api('/v1/permanence/managers', { method: 'POST', body: { action } });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await refresh();
    } catch {
      Alert.alert(action === 'take' ? 'Impossible de prendre la main' : 'Impossible de quitter le rôle', 'Réessayez dans un instant.');
    } finally {
      setBusy(false);
    }
  };
  const managers = presence.managers;

  const available = team?.present.filter(p => p.status === 'available').length ?? 0;
  const inTicket = team?.present.filter(p => p.status === 'in_ticket').length ?? 0;

  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>Permanence en cours</Text>
      <Text style={styles.title}>{permanence.title}</Text>
      <Text style={styles.text}>{formatRange(permanence.start, permanence.end)}</Text>
      {managers && (
        <Text style={managers.length ? styles.text : styles.warning}>
          {managers.length
            ? `Responsable : ${managers.map(m => m.name).join(' et ')}`
            : 'Aucun responsable actif : les nouvelles écoutes attendent.'}
        </Text>
      )}
      {me.canManage && me.present && !me.manager && (
        <TextButton title={managers?.length ? 'Être aussi responsable' : 'Prendre la main'} onPress={() => void manage('take')} />
      )}
      {me.manager && <TextButton title="Quitter le rôle de responsable" onPress={() => void manage('release')} destructive />}

      {team && (
        <Text style={styles.text}>
          {team.present.length === 0
            ? 'Personne n\'a encore rejoint la permanence.'
            : `${available} disponible${available > 1 ? 's' : ''} · ${inTicket} en écoute`}
          {team.expected.length > 0 ? ` · ${team.expected.length} attendu${team.expected.length > 1 ? 's' : ''}` : ''}
        </Text>
      )}
      {/* Managers with nobody free: call for reinforcement */}
      {team && available === 0 && <ReinforcementButton waiting={waiting.length} available={available} />}

      {me.present ? (
        <View style={styles.actions}>
          <Text style={styles.present}>Vous êtes présent·e : les écoutes peuvent vous être attribuées.</Text>
          <TextButton title="Quitter la permanence" onPress={() => void act('leave')} destructive />
        </View>
      ) : me.canJoin ? (
        <View style={styles.actions}>
          <PrimaryButton title="Rejoindre la permanence" onPress={() => void act('join')} loading={busy} />
          {!me.registered && <Text style={styles.note}>Vous n’êtes pas inscrit·e à cette permanence.</Text>}
        </View>
      ) : null}

      <ReceptionSwitch />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginBottom: 24,
    padding: 16,
    gap: 4,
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
  title: {
    fontSize: 20,
    fontWeight: '600',
    color: colors.label,
  },
  text: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.secondaryLabel,
  },
  actions: {
    marginTop: 12,
    gap: 8,
  },
  warning: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.danger,
  },
  present: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.label,
  },
  note: {
    fontSize: 13,
    color: colors.secondaryLabel,
    textAlign: 'center',
  },
});
