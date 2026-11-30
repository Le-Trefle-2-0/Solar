import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, Switch, Text, View } from 'react-native';

import { colors, SOLAR_GREEN } from '@/constants/colors';
import { api } from '@/lib/api';
import { useSocketEvent } from '@/lib/socket';

/** GET /v1/permanence/reception */
interface Reception {
  permanence: { id: string; title: string; end: string } | null;
  paused: boolean;
  canPause: boolean;
  canResume: boolean;
}

/**
 * Managers, during a permanence: stop new écoutes from opening (website and Discord) while the team
 * is overwhelmed, then open again. Écoutes in progress go on; the next permanence opens as planned.
 */
export function ReceptionSwitch() {
  const [state, setState] = useState<Reception | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<Reception>('/v1/permanence/reception').then(setState).catch(() => undefined);
  }, []);

  useEffect(load, [load]);
  // Another manager paused or resumed
  useSocketEvent('receptionUpdate', load);

  if (!state?.permanence || (!state.canPause && !state.canResume)) return null;
  const open = !state.paused;
  // Only what my permissions allow: pausing, resuming, or both
  const disabled = busy || (open ? !state.canPause : !state.canResume);

  const set = async (paused: boolean) => {
    setBusy(true);
    try {
      setState(await api<Reception>('/v1/permanence/reception', { body: { paused } }));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      Alert.alert('Changement impossible', 'Réessayez dans un instant.');
    } finally {
      setBusy(false);
    }
  };

  const toggle = (on: boolean) => {
    if (on) return void set(false);
    Alert.alert(
      'Suspendre les nouvelles écoutes ?',
      'Plus personne ne pourra ouvrir d’écoute (site et Discord) jusqu’à la réouverture. Les écoutes en cours continuent.',
      [
        { text: 'Annuler', style: 'cancel' },
        { text: 'Suspendre', style: 'destructive', onPress: () => void set(true) },
      ],
    );
  };

  return (
    <View style={styles.row}>
      <View style={styles.text}>
        <Text style={styles.title}>Nouvelles écoutes</Text>
        <Text style={[styles.status, !open && styles.paused]}>
          {open ? 'Ouvertes' : 'Suspendues : les écoutes en cours continuent'}
        </Text>
      </View>
      <Switch
        value={open}
        onValueChange={toggle}
        disabled={disabled}
        trackColor={{ true: SOLAR_GREEN }}
        accessibilityLabel="Accepter de nouvelles écoutes"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
  },
  text: {
    flex: 1,
  },
  title: {
    fontSize: 17,
    color: colors.label,
  },
  status: {
    fontSize: 13,
    color: colors.secondaryLabel,
  },
  paused: {
    color: colors.warning,
  },
});
