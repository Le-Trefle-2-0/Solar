import * as Notifications from 'expo-notifications';
import { Stack } from 'expo-router/stack';
import { useCallback, useEffect, useState } from 'react';
import { ActionSheetIOS, ActivityIndicator, Alert, Linking, Platform, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { Row, Section } from '@/components/grouped';
import { colors, SOLAR_GREEN } from '@/constants/colors';
import { readable } from '@/lib/layout';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { ReinforcementSettings } from '@/screens/reinforcement-settings';

/** GET /v1/notifications/preferences: the same choices as on the website and the desktop app. */
interface Preferences {
  ticketMessage: boolean;
  ticketAssigned: boolean;
  ticketOpened: boolean;
  permanenceStart: boolean;
  permanenceLead: number;
  /** Absent from an older server */
  transmissionReminder?: boolean;
  planningGaps?: boolean;
  reinforcementCalls?: boolean;
  reinforcementPausedUntil?: string | null;
  /** Available for voice reinforcements too (absent from an older server) */
  reinforcementVoice?: boolean;
}

const LEADS = [0, 5, 10, 15, 30, 60];
const leadLabel = (m: number) => (m === 0 ? 'Au début' : m === 60 ? '1 heure avant' : `${m} min avant`);

/** A row with a switch, like the system's settings. */
function Toggle({ title, subtitle, value, onChange }: { title: string; subtitle?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row
      title={title}
      subtitle={subtitle}
      accessory={<Switch value={value} onValueChange={onChange} trackColor={{ true: SOLAR_GREEN }} accessibilityLabel={title} />}
    />
  );
}

/**
 * Which notifications this account receives, on the phone as on the desktop app: shared with the
 * website's settings. Whether the phone shows them at all is iOS's own setting.
 */
export function NotificationSettings() {
  const { can } = useSession();
  // Those who may take écoutes: the only ones a reinforcement call reaches
  const canTakeEcoutes = ['tickets.close', 'tickets.read_all', 'tickets.send_message', 'tickets.send_message_all'].some(can);
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [allowed, setAllowed] = useState<boolean | null>(null);

  useEffect(() => {
    api<{ preferences: Preferences }>('/v1/notifications/preferences')
      .then(res => setPrefs(res.preferences))
      .catch(() => Alert.alert('Préférences indisponibles', 'Réessayez dans un instant.'));
    Notifications.getPermissionsAsync()
      .then(p => setAllowed(p.status === 'granted'))
      .catch(() => setAllowed(null));
  }, []);

  /** Saved at once; put back if the server refuses. */
  const change = useCallback(async (changes: Partial<Preferences>): Promise<void> => {
    const before = prefs;
    setPrefs(p => (p ? { ...p, ...changes } : p));
    try {
      const res = await api<{ preferences: Preferences }>('/v1/notifications/preferences', { method: 'PUT', body: changes });
      setPrefs(res.preferences);
    } catch {
      setPrefs(before);
      Alert.alert('Préférence non enregistrée', 'Réessayez dans un instant.');
    }
  }, [prefs]);

  const chooseLead = () => {
    if (!prefs) return;
    const labels = LEADS.map(m => `${m === prefs.permanenceLead ? '✓ ' : ''}${leadLabel(m)}`);
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: 'Rappel avant une permanence', options: [...labels, 'Annuler'], cancelButtonIndex: labels.length },
        i => {
          if (i < LEADS.length) void change({ permanenceLead: LEADS[i] });
        },
      );
    } else {
      Alert.alert('Rappel', undefined, [...LEADS.slice(0, 3).map(m => ({ text: leadLabel(m), onPress: () => void change({ permanenceLead: m }) })), { text: 'Annuler', style: 'cancel' as const }]);
    }
  };

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: colors.background }} contentContainerStyle={[styles.content, readable]}>
      <Stack.Screen options={{ title: 'Notifications', headerLargeTitleEnabled: false }} />

      {allowed === false && (
        <Section footer="Les notifications de Solar sont désactivées pour ce téléphone dans les réglages d’iOS.">
          <Row title="Ouvrir les Réglages" onPress={() => void Linking.openSettings()} />
        </Section>
      )}

      {!prefs ? (
        <View style={styles.loading}><ActivityIndicator /></View>
      ) : (
        <>
          <Section title="Écoutes" footer="Elles n’arrivent que lorsque Solar n’est pas à l’écran, et ne montrent jamais le contenu d’une écoute.">
            <Toggle title="Messages" subtitle="Dans les écoutes qui vous sont attribuées" value={prefs.ticketMessage} onChange={v => void change({ ticketMessage: v })} />
            <Toggle title="Écoute attribuée" subtitle="Quand une écoute vous est confiée" value={prefs.ticketAssigned} onChange={v => void change({ ticketAssigned: v })} />
            {can('tickets.attribute') && (
              <Toggle
                title="Nouvelle écoute en attente"
                subtitle="Pendant une permanence où vous êtes inscrit·e, et les demandes d’observation"
                value={prefs.ticketOpened}
                onChange={v => void change({ ticketOpened: v })}
              />
            )}
            {prefs.transmissionReminder !== undefined && can('tickets.transmission') && (
              <Toggle
                title="Transmission à rédiger"
                subtitle="Une demi-heure après la fin d’une de vos écoutes, puis le lendemain"
                value={prefs.transmissionReminder}
                onChange={v => void change({ transmissionReminder: v })}
              />
            )}
          </Section>

          <Section title="Planning" footer="Les mêmes choix s’appliquent à l’application de bureau et se règlent aussi sur le site.">
            <Toggle title="Rappel de permanence" subtitle="Avant une permanence où vous êtes inscrit·e" value={prefs.permanenceStart} onChange={v => void change({ permanenceStart: v })} />
            {prefs.permanenceStart && <Row title="Moment du rappel" detail={leadLabel(prefs.permanenceLead)} onPress={chooseLead} />}
            {prefs.planningGaps !== undefined && can('permanence.open') && (
              <Toggle
                title="Permanence incomplète"
                subtitle="Quand il manque des bénévoles à une permanence des 48 prochaines heures"
                value={prefs.planningGaps}
                onChange={v => void change({ planningGaps: v })}
              />
            )}
          </Section>

          {prefs.reinforcementCalls !== undefined && canTakeEcoutes && (
            <ReinforcementSettings
              prefs={{ reinforcementCalls: prefs.reinforcementCalls, reinforcementPausedUntil: prefs.reinforcementPausedUntil ?? null, reinforcementVoice: prefs.reinforcementVoice }}
              canVoice={can('tickets.launch_voice') && prefs.reinforcementVoice !== undefined}
              change={change}
            />
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingTop: 8,
    paddingBottom: 32,
  },
  loading: {
    padding: 32,
  },
});
