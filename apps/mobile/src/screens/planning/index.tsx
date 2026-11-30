import * as Haptics from 'expo-haptics';
import { useFocusEffect, useRouter } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { SymbolView } from 'expo-symbols';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { EmptyState, Row, Section } from '@/components/grouped';
import { dayKey, MonthCalendar, type DayMark } from '@/components/month-calendar';
import { colors, SOLAR_GREEN } from '@/constants/colors';
import { api, ApiError } from '@/lib/api';
import { formatDay, formatRange, formatShortDay } from '@/lib/format';
import { canActOnOthers, slotTitle, type MyRegistration, type Permanence, type Slot } from '@/lib/planning';
import { useSession } from '@/lib/session';

function Badge({ label, tone }: { label: string; tone: 'confirmed' | 'pending' }) {
  return (
    <View style={[styles.badge, tone === 'pending' && styles.badgePending]}>
      <Text style={[styles.badgeText, tone === 'pending' && styles.badgeTextPending]}>{label}</Text>
    </View>
  );
}

const freePlaces = (slot: Slot) => Math.max(0, slot.goalCount - slot.registrationsCount);

export function Planning() {
  const router = useRouter();
  const { roles, can } = useSession();
  const [events, setEvents] = useState<Permanence[] | null>(null);
  const [mine, setMine] = useState<MyRegistration[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [registering, setRegistering] = useState<string | null>(null);
  /** When the list was read: "today" and the deadlines are judged from there. */
  const [loadedAt, setLoadedAt] = useState(0);
  const [month, setMonth] = useState<Date | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, regs] = await Promise.all([
        api<{ events: Permanence[] }>('/v1/events'),
        api<{ registrations: MyRegistration[] }>('/v1/events/registrations/mine'),
      ]);
      setEvents(list.events ?? []);
      setMine(regs.registrations ?? []);
      setLoadedAt(Date.now());
      setError(null);
    } catch {
      setError('Impossible de charger le planning. Tirez pour réessayer.');
    }
  }, []);

  // Each time the tab is shown: registrations may have changed on a permanence's page
  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  const today = loadedAt ? dayKey(loadedAt) : '';
  const shownMonth = month ?? (loadedAt ? new Date(loadedAt) : null);
  const selectedDay = selected ?? today;

  const statusOf = useCallback((eventId: string) => {
    const regs = mine.filter(r => r.eventId === eventId);
    if (regs.some(r => r.status === 'confirmed')) return 'confirmed' as const;
    if (regs.some(r => r.status === 'pending')) return 'pending' as const;
    return null;
  }, [mine]);

  /** The slots of a permanence I could register on now: my role, a free place. */
  const openSlotsFor = useCallback(
    (e: Permanence) => (can('permanence.register') ? e.roleSlots.filter(s => roles.includes(s.role) && freePlaces(s) > 0) : []),
    [roles, can],
  );

  const { marks, byDay, upcomingMine, requests } = useMemo(() => {
    const marks = new Map<string, DayMark>();
    const byDay = new Map<string, Permanence[]>();
    const sorted = [...(events ?? [])].sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
    for (const e of sorted) {
      const key = dayKey(e.start);
      byDay.set(key, [...(byDay.get(key) ?? []), e]);
      const mark: DayMark = statusOf(e.id) ? 'mine' : openSlotsFor(e).length > 0 ? 'open' : 'other';
      const current = marks.get(key);
      // "mine" wins over "open", which wins over "other"
      if (!current || current === 'other' || (current === 'open' && mark === 'mine')) marks.set(key, mark);
    }
    const upcomingMine = sorted.filter(e => statusOf(e.id) && new Date(e.end).getTime() >= loadedAt);
    // Managers: permanences to come with requests on slots they may handle
    const requests = sorted
      .filter(e => new Date(e.end).getTime() >= loadedAt)
      .map(e => ({
        event: e,
        count: e.roleSlots
          .filter(s => canActOnOthers(can, roles, s.role, 'register'))
          .reduce((n, s) => n + (s.pendingCount ?? 0), 0),
      }))
      .filter(r => r.count > 0);
    return { marks, byDay, upcomingMine, requests };
  }, [events, statusOf, openSlotsFor, loadedAt, can, roles]);

  const register = (e: Permanence) => {
    const slots = openSlotsFor(e);
    // Several possible slots: the permanence's page lets you choose
    if (slots.length !== 1) return router.push({ pathname: '/permanence/[id]', params: { id: e.id } });
    const slot = slots[0];
    const request = e.registrationDeadline ? loadedAt > new Date(e.registrationDeadline).getTime() : false;
    Alert.alert(request ? 'Demander l’inscription ?' : 'Vous inscrire ?', `${e.title}\n${formatDay(e.start)}, ${formatRange(e.start, e.end)}\n${slotTitle(slot)}`, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: request ? 'Demander' : 'M’inscrire',
        onPress: async () => {
          setRegistering(e.id);
          try {
            await api(`/v1/events/${encodeURIComponent(e.id)}/register`, {
              body: { roleSlotId: slot.id, ...(slot.part ? { part: slot.part } : {}) },
            });
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            await load();
          } catch (err) {
            Alert.alert('Inscription impossible', err instanceof ApiError && !/^Erreur \d+$/.test(err.message) ? err.message : 'Réessayez dans un instant.');
          } finally {
            setRegistering(null);
          }
        },
      },
    ]);
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const dayEvents = byDay.get(selectedDay) ?? [];

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: colors.background }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}>
      {can('permanence.open') && (
        <Stack.Screen
          options={{
            headerRight: () => (
              <Pressable
                onPress={() => router.push({ pathname: '/nouvelle-permanence', params: selectedDay ? { day: selectedDay } : {} })}
                accessibilityRole="button"
                accessibilityLabel="Nouvelle permanence"
                hitSlop={8}>
                <SymbolView name={{ ios: 'plus', android: 'add' }} size={22} tintColor={colors.label} />
              </Pressable>
            ),
          }}
        />
      )}
      {error && <EmptyState title="Erreur" message={error} />}
      {events === null && !error && <ActivityIndicator style={styles.loading} />}

      {requests.length > 0 && (
        <Section title="Demandes à traiter">
          {requests.map(({ event: e, count }) => (
            <Row
              key={e.id}
              title={e.title}
              subtitle={`${formatShortDay(e.start)} · ${formatRange(e.start, e.end)}`}
              accessory={<Badge label={`${count} demande${count > 1 ? 's' : ''}`} tone="pending" />}
              onPress={() => router.push({ pathname: '/permanence/[id]', params: { id: e.id } })}
            />
          ))}
        </Section>
      )}

      {shownMonth && (
        <MonthCalendar
          month={shownMonth}
          selected={selectedDay}
          today={today}
          marks={marks}
          onSelect={setSelected}
          onChangeMonth={delta => setMonth(new Date(shownMonth.getFullYear(), shownMonth.getMonth() + delta, 1))}
        />
      )}

      {events !== null && selectedDay && (
        <Section title={formatDay(new Date(`${selectedDay}T12:00:00`))}>
          {dayEvents.length === 0 ? (
            <Row title="Aucune permanence ce jour-là" />
          ) : dayEvents.map(e => {
            const status = statusOf(e.id);
            const over = new Date(e.end).getTime() < loadedAt;
            const open = !over && !status ? openSlotsFor(e) : [];
            const free = e.roleSlots.reduce((n, s) => n + freePlaces(s), 0);
            return (
              <Row
                key={e.id}
                title={e.title}
                subtitle={`${formatRange(e.start, e.end)} · ${over ? 'terminée' : free > 0 ? `${free} place${free > 1 ? 's' : ''} libre${free > 1 ? 's' : ''}` : 'complet'}`}
                accessory={
                  status ? (
                    <Badge label={status === 'confirmed' ? 'Inscrit·e' : 'Demande'} tone={status} />
                  ) : open.length > 0 ? (
                    registering === e.id ? <ActivityIndicator /> : (
                      <Pressable
                        onPress={() => register(e)}
                        style={({ pressed }) => [styles.chip, pressed && { opacity: 0.7 }]}
                        accessibilityRole="button"
                        accessibilityLabel={`S’inscrire à ${e.title}`}
                        hitSlop={6}>
                        <Text style={styles.chipText}>S’inscrire</Text>
                      </Pressable>
                    )
                  ) : undefined
                }
                onPress={() => router.push({ pathname: '/permanence/[id]', params: { id: e.id } })}
              />
            );
          })}
        </Section>
      )}

      {upcomingMine.length > 0 && (
        <Section title="Mes prochaines permanences">
          {upcomingMine.map(e => (
            <Row
              key={e.id}
              title={e.title}
              subtitle={`${formatShortDay(e.start)} · ${formatRange(e.start, e.end)}`}
              accessory={statusOf(e.id) === 'pending' ? <Badge label="Demande" tone="pending" /> : undefined}
              onPress={() => router.push({ pathname: '/permanence/[id]', params: { id: e.id } })}
            />
          ))}
        </Section>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  loading: {
    marginVertical: 32,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(140, 192, 136, 0.25)',
  },
  badgePending: {
    backgroundColor: 'rgba(255, 159, 10, 0.2)',
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.success,
  },
  badgeTextPending: {
    color: colors.warning,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: SOLAR_GREEN,
  },
  chipText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.onAccent,
  },
});
