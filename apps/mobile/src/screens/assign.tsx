import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, View } from 'react-native';

import { EmptyState, Row, Section } from '@/components/grouped';
import { colors } from '@/constants/colors';
import { readable } from '@/lib/layout';
import { api, ApiError } from '@/lib/api';
import { useEcoutes } from '@/lib/ecoutes';
import { ecouteTitle } from '@/lib/format';
import { useSession } from '@/lib/session';

const REFUSALS: Record<string, string> = {
  not_present: "Cette personne n'a pas rejoint la permanence.",
  busy: 'Cette personne est déjà en écoute.',
  ticket_closed: "L'écoute est terminée.",
};

/** Managers: the volunteers present and free for this écoute, to assign it to one of them. */
export function Assign({ channelId }: { channelId: string }) {
  const router = useRouter();
  const { me } = useSession();
  const { byChannel, refresh } = useEcoutes();
  const ticket = byChannel(channelId);
  const [people, setPeople] = useState<{ id: string; name: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<string | null>(null);

  useEffect(() => {
    api<{ id: string; name: string }[]>(`/v1/events/getAvailable?channelID=${encodeURIComponent(channelId)}`)
      .then(setPeople)
      .catch(() => setError('Impossible de charger les bénévoles disponibles.'));
  }, [channelId]);

  const assign = async (person: { id: string; name: string }) => {
    if (!ticket) return;
    setAssigning(person.id);
    try {
      await api('/v1/tickets/assign', { body: { ticketID: ticket.id, assignmentID: person.id } });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await refresh();
      router.back();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      Alert.alert("Attribution impossible", (code && REFUSALS[code]) ?? 'Réessayez dans un instant.');
    } finally {
      setAssigning(null);
    }
  };

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={styles.screen} contentContainerStyle={[styles.content, readable]}>
      {error ? (
        <EmptyState title="Erreur" message={error} />
      ) : people === null ? (
        <View style={styles.loading}><ActivityIndicator /></View>
      ) : people.length === 0 ? (
        <EmptyState
          title="Personne de disponible"
          message="Aucun·e bénévole présent·e dans la permanence n'est libre pour le moment."
        />
      ) : (
        <Section
          title={ticket ? ecouteTitle(ticket.id) : undefined}
          footer="Bénévoles présent·es dans la permanence, sans écoute en cours.">
          {people.map(p => (
            <Row
              key={p.id}
              title={p.id === me?.id ? `${p.name} (vous)` : p.name}
              icon={{ ios: 'person.crop.circle', android: 'account_circle' }}
              accessory={assigning === p.id ? <ActivityIndicator /> : undefined}
              chevron={false}
              onPress={() => void assign(p)}
              accessibilityHint="Attribue l'écoute à cette personne"
            />
          ))}
        </Section>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    backgroundColor: colors.background,
  },
  content: {
    paddingTop: 16,
  },
  loading: {
    padding: 32,
  },
});
