import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { ActionSheetIOS, ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, SOLAR_GREEN } from '@/constants/colors';
import { api, ApiError } from '@/lib/api';
import { canActOnOthers, slotTitle, type Slot } from '@/lib/planning';
import { useSession } from '@/lib/session';

const refusal = (e: unknown) => (e instanceof ApiError && e.message && !/^Erreur \d+$/.test(e.message) ? e.message : 'Réessayez dans un instant.');

/** A small text action, like the buttons in a list row. */
function Action({ title, onPress, tone = 'plain' }: { title: string; onPress: () => void; tone?: 'plain' | 'accept' | 'danger' }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" hitSlop={8} style={({ pressed }) => pressed && { opacity: 0.6 }}>
      <Text style={[styles.action, tone === 'accept' && styles.accept, tone === 'danger' && styles.danger]}>{title}</Text>
    </Pressable>
  );
}

/**
 * For those who manage the planning (accept requests, put someone on a slot, take them off): the
 * slot's people with what can be done for each. Nothing for the others: they see the summary above.
 */
export function SlotManagement({ eventId, slot, over, onChanged }: { eventId: string; slot: Slot; over: boolean; onChanged: () => Promise<void> }) {
  const { me, roles, can } = useSession();
  const [busy, setBusy] = useState(false);
  const mayRegister = canActOnOthers(can, roles, slot.role, 'register');
  const mayRemove = canActOnOthers(can, roles, slot.role, 'unregister');
  if (over || (!mayRegister && !mayRemove)) return null;

  const run = async (task: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    try {
      await task();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await onChanged();
    } catch (e) {
      Alert.alert(failure, refusal(e));
    } finally {
      setBusy(false);
    }
  };

  const part = slot.part ? { part: slot.part } : {};

  const decide = (registrationId: string, status: 'confirmed' | 'rejected') =>
    run(() => api(`/v1/events/registrations/${encodeURIComponent(registrationId)}/status`, { body: { status } }), 'Demande non traitée');

  const decideLeave = (registrationId: string, decision: 'approve' | 'refuse') =>
    run(() => api(`/v1/events/registrations/${encodeURIComponent(registrationId)}/withdrawal`, { body: { decision } }), 'Demande non traitée');

  const remove = (userId: string, name: string) =>
    Alert.alert(`Retirer ${name} ?`, slotTitle(slot), [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Retirer',
        style: 'destructive',
        onPress: () => void run(
          () => api(`/v1/events/${encodeURIComponent(eventId)}/unregister`, { body: { roleSlotId: slot.id, userId, ...part } }),
          'Impossible de retirer cette personne',
        ),
      },
    ]);

  // Members holding the slot's role and not on it yet
  const add = async () => {
    setBusy(true);
    let users: { id: string; name: string }[] = [];
    try {
      users = (await api<{ users: { id: string; name: string }[] }>(
        `/v1/events/${encodeURIComponent(eventId)}/slots/${encodeURIComponent(slot.id)}/candidates`,
      )).users ?? [];
    } catch (e) {
      Alert.alert('Liste indisponible', refusal(e));
      return;
    } finally {
      setBusy(false);
    }
    if (!users.length) {
      Alert.alert('Personne à ajouter', `Tous les membres « ${slot.role} » sont déjà sur ce créneau.`);
      return;
    }
    const register = (u: { id: string; name: string }) => void run(
      () => api(`/v1/events/${encodeURIComponent(eventId)}/register`, { body: { roleSlotId: slot.id, userId: u.id, ...part } }),
      'Inscription impossible',
    );
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: `Ajouter sur « ${slotTitle(slot)} »`, options: [...users.map(u => u.name), 'Annuler'], cancelButtonIndex: users.length },
        i => {
          if (i < users.length) register(users[i]);
        },
      );
    } else {
      Alert.alert('Ajouter', undefined, [
        ...users.slice(0, 8).map(u => ({ text: u.name, onPress: () => register(u) })),
        { text: 'Annuler', style: 'cancel' as const },
      ]);
    }
  };

  const regs = slot.registrations ?? [];
  const pending = regs.filter(r => r.status === 'pending');
  const leaving = regs.filter(r => r.status === 'confirmed' && r.withdrawalRequested);
  const others = regs.filter(r => r.status === 'confirmed' && !r.withdrawalRequested && r.user.id !== me?.id);

  return (
    <View style={styles.box}>
      {pending.length > 0 && mayRegister && (
        <View style={styles.group}>
          <Text style={styles.groupTitle}>Demandes à traiter</Text>
          {pending.map(r => (
            <View key={r.id} style={styles.person}>
              <Text style={styles.name} numberOfLines={1}>{r.user.id === me?.id ? 'Vous' : r.user.name}</Text>
              <Action title="Refuser" tone="danger" onPress={() => void decide(r.id, 'rejected')} />
              <Action title="Accepter" tone="accept" onPress={() => void decide(r.id, 'confirmed')} />
            </View>
          ))}
        </View>
      )}
      {leaving.length > 0 && mayRemove && (
        <View style={styles.group}>
          <Text style={styles.groupTitle}>Demandent à se retirer</Text>
          {leaving.map(r => (
            <View key={r.id} style={styles.person}>
              <Text style={styles.name} numberOfLines={1}>{r.user.id === me?.id ? 'Vous' : r.user.name}</Text>
              {/* Someone else answers my own request (admins excepted) */}
              {(r.user.id !== me?.id || can('admin.sudo')) && (
                <>
                  <Action title="Garder" onPress={() => void decideLeave(r.id, 'refuse')} />
                  <Action title="Accepter" tone="accept" onPress={() => void decideLeave(r.id, 'approve')} />
                </>
              )}
            </View>
          ))}
        </View>
      )}
      {mayRemove && others.length > 0 && (
        <View style={styles.group}>
          <Text style={styles.groupTitle}>Inscrit·es</Text>
          {others.map(r => (
            <View key={r.id} style={styles.person}>
              <Text style={styles.name} numberOfLines={1}>{r.user.name}</Text>
              <Action title="Retirer" tone="danger" onPress={() => remove(r.user.id, r.user.name)} />
            </View>
          ))}
        </View>
      )}
      {mayRegister && (busy ? <ActivityIndicator style={styles.busy} /> : <Action title="+ Ajouter quelqu’un (sans validation)" onPress={() => void add()} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    marginTop: 4,
    paddingTop: 10,
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
  },
  group: {
    gap: 6,
  },
  groupTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.secondaryLabel,
    textTransform: 'uppercase',
  },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    minHeight: 32,
  },
  name: {
    flex: 1,
    fontSize: 15,
    color: colors.label,
  },
  action: {
    fontSize: 15,
    color: SOLAR_GREEN,
    fontWeight: '600',
  },
  accept: {
    color: colors.success,
  },
  danger: {
    color: colors.danger,
  },
  busy: {
    alignSelf: 'flex-start',
  },
});
