import * as Haptics from 'expo-haptics';
import { useFocusEffect } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton, TextButton } from '@/components/button';
import { EmptyState } from '@/components/grouped';
import { colors } from '@/constants/colors';
import { readable } from '@/lib/layout';
import { api, ApiError } from '@/lib/api';
import { formatDay, formatRange, formatShortDay, formatTime } from '@/lib/format';
import { placesLabel, slotTitle, type Permanence, type Slot } from '@/lib/planning';
import { useSession } from '@/lib/session';
import { SlotManagement } from '@/screens/planning/slot-management';

/** A permanence: its slots, who is registered, and registering on the slots my roles allow. */
export function PermanenceDetail({ id }: { id: string }) {
  const { me, roles, can } = useSession();
  const [event, setEvent] = useState<Permanence | null>(null);
  /** When the permanence was read: decides "deadline passed" without reading the clock while drawing. */
  const [loadedAt, setLoadedAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busySlot, setBusySlot] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api<{ event: Permanence }>(`/v1/events/${encodeURIComponent(id)}`);
      setEvent(res.event);
      setLoadedAt(Date.now());
      setError(null);
    } catch {
      setError('Impossible de charger cette permanence.');
    }
  }, [id]);

  // Each time the screen is shown
  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  const act = async (slot: Slot, action: 'register' | 'unregister') => {
    setBusySlot(slot.id);
    try {
      const res = await api<{ registration?: { status?: string; withdrawalRequested?: boolean } }>(
        `/v1/events/${encodeURIComponent(id)}/${action}`,
        { body: { roleSlotId: slot.id, ...(slot.part ? { part: slot.part } : {}) } },
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (res.registration?.status === 'pending') {
        Alert.alert('Demande envoyée', 'Un·e responsable va valider votre inscription.');
      } else if (res.registration?.withdrawalRequested) {
        Alert.alert('Demande envoyée', 'Vous restez inscrit·e jusqu’à ce qu’un·e responsable accepte votre retrait.');
      }
      await load();
    } catch (e) {
      // The API explains refusals in French (full, deadline passed, role not allowed…)
      Alert.alert(action === 'register' ? 'Inscription impossible' : 'Désinscription impossible',
        e instanceof ApiError && e.message && !/^Erreur \d+$/.test(e.message) ? e.message : 'Réessayez dans un instant.');
    } finally {
      setBusySlot(null);
    }
  };

  /** Takes back my request to leave: I stay on the slot. */
  const stay = async (slot: Slot, registrationId: string) => {
    setBusySlot(slot.id);
    try {
      await api(`/v1/events/registrations/${encodeURIComponent(registrationId)}/withdrawal`, { body: { decision: 'cancel' } });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await load();
    } catch (e) {
      Alert.alert('Action impossible', e instanceof ApiError && e.message && !/^Erreur \d+$/.test(e.message) ? e.message : 'Réessayez dans un instant.');
    } finally {
      setBusySlot(null);
    }
  };

  if (error) return <EmptyState title="Erreur" message={error} />;
  if (!event) return <View style={styles.loading}><ActivityIndicator /></View>;

  const afterDeadline = event.registrationDeadline ? loadedAt > new Date(event.registrationDeadline).getTime() : false;
  const over = new Date(event.end).getTime() < loadedAt;

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={{ backgroundColor: colors.background }} contentContainerStyle={[styles.content, readable]}>
      <Stack.Screen options={{ title: event.title, headerLargeTitleEnabled: false }} />

      <View style={styles.header}>
        <Text style={styles.date}>{formatDay(event.start)}</Text>
        <Text style={styles.time}>{formatRange(event.start, event.end)}</Text>
        {!!event.description && <Text style={styles.description}>{event.description}</Text>}
        {event.registrationDeadline && !over && (
          <Text style={styles.deadline}>
            {afterDeadline
              ? "Inscriptions closes : s'inscrire ou se retirer devient une demande, qu'un·e responsable accepte."
              : `Inscriptions libres jusqu'au ${formatShortDay(event.registrationDeadline)} à ${formatTime(event.registrationDeadline)}.`}
          </Text>
        )}
      </View>

      {event.roleSlots.map(slot => {
        const mine = slot.registrations?.find(r => r.user.id === me?.id);
        const eligible = roles.includes(slot.role);
        const others = (slot.registrations ?? []).filter(r => r.status === 'confirmed');
        const name = (r: (typeof others)[number]) =>
          `${r.user.id === me?.id ? 'Vous' : r.user.name}${r.withdrawalRequested ? ' (retrait demandé)' : ''}`;
        // After the deadline, leaving is a request for everyone, managers included
        const leaveIsRequest = afterDeadline;
        const pending = (slot.registrations ?? []).filter(r => r.status === 'pending');
        return (
          <View key={slot.id} style={styles.slot}>
            <View style={styles.slotHeader}>
              <Text style={styles.slotTitle}>{slotTitle(slot)}</Text>
              <Text style={styles.places}>{placesLabel(slot)}</Text>
            </View>

            {others.length > 0 ? (
              <Text style={styles.people}>{others.map(name).join(', ')}</Text>
            ) : (
              <Text style={styles.peopleEmpty}>Personne d’inscrit pour le moment.</Text>
            )}
            {pending.length > 0 && (
              <Text style={styles.pending}>En attente : {pending.map(r => (r.user.id === me?.id ? 'vous' : r.user.name)).join(', ')}</Text>
            )}

            {!over && (mine ? (
              mine.withdrawalRequested ? (
                <>
                  <Text style={styles.pending}>Vous avez demandé à vous retirer : un·e responsable doit accepter.</Text>
                  <TextButton title="Rester inscrit·e" onPress={() => void stay(slot, mine.id)} />
                </>
              ) : can('permanence.unregister') && (
                <TextButton
                  title={mine.status === 'pending' ? 'Retirer ma demande' : leaveIsRequest ? 'Demander à me retirer' : 'Me désinscrire'}
                  onPress={() =>
                    Alert.alert(
                      mine.status === 'pending' ? 'Retirer votre demande ?' : leaveIsRequest ? 'Demander à vous retirer ?' : 'Vous désinscrire ?',
                      mine.status !== 'pending' && leaveIsRequest
                        ? `${slotTitle(slot)}\nLes inscriptions sont closes : vous restez inscrit·e jusqu’à ce qu’un·e responsable accepte.`
                        : slotTitle(slot),
                      [
                        { text: 'Annuler', style: 'cancel' },
                        {
                          text: mine.status !== 'pending' && leaveIsRequest ? 'Envoyer la demande' : 'Confirmer',
                          style: 'destructive',
                          onPress: () => void act(slot, 'unregister'),
                        },
                      ],
                    )}
                  destructive
                />
              )
            ) : eligible && can('permanence.register') ? (
              <PrimaryButton
                title={afterDeadline ? "Demander l'inscription" : "M'inscrire"}
                onPress={() => void act(slot, 'register')}
                loading={busySlot === slot.id}
                disabled={slot.registrationsCount >= slot.goalCount}
              />
            ) : null)}
            <SlotManagement eventId={event.id} slot={slot} over={over} onChanged={load} />
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  loading: {
    padding: 32,
  },
  content: {
    padding: 16,
    gap: 16,
  },
  header: {
    gap: 4,
  },
  date: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.label,
  },
  time: {
    fontSize: 17,
    color: colors.secondaryLabel,
  },
  description: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.label,
    marginTop: 8,
  },
  deadline: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.secondaryLabel,
    marginTop: 8,
  },
  slot: {
    backgroundColor: colors.card,
    borderRadius: 14,
    borderCurve: 'continuous',
    padding: 16,
    gap: 8,
  },
  slotHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: 12,
  },
  slotTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '600',
    color: colors.label,
  },
  places: {
    fontSize: 13,
    color: colors.secondaryLabel,
  },
  people: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.label,
  },
  peopleEmpty: {
    fontSize: 15,
    color: colors.tertiaryLabel,
  },
  pending: {
    fontSize: 13,
    color: colors.secondaryLabel,
  },
});
