import * as Haptics from 'expo-haptics';
import { useFocusEffect, useRouter } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { SymbolView } from 'expo-symbols';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { EmptyState, Row, Section } from '@/components/grouped';
import { dayKey, MonthCalendar, type DayMark } from '@/components/month-calendar';
import { colors, SOLAR_GREEN } from '@/constants/colors';
import { readable, useListColumn, useWide } from '@/lib/layout';
import { api, ApiError } from '@/lib/api';
import { formatDay, formatRange, formatShortDay } from '@/lib/format';
import { slotTitle, type MyRegistration, type Permanence, type PlanningRequest, type Slot } from '@/lib/planning';
import { useSession } from '@/lib/session';

function Badge({ label, tone }: { label: string; tone: 'confirmed' | 'pending' | 'leaving' }) {
  return (
    <View style={[styles.badge, tone !== 'confirmed' && styles.badgePending]}>
      <Text style={[styles.badgeText, tone !== 'confirmed' && styles.badgeTextPending]}>{label}</Text>
    </View>
  );
}

/** People still missing to reach the slot's target (a target, not a limit: more are welcome). */
const missingFor = (slot: Slot) => Math.max(0, slot.goalCount - slot.registrationsCount);

const BADGES = {
  confirmed: 'Inscrit·e',
  pending: 'Demande',
  leaving: 'Retrait demandé',
} as const;

const refusal = (e: unknown) => (e instanceof ApiError && e.message && !/^Erreur \d+$/.test(e.message) ? e.message : 'Réessayez dans un instant.');

export function Planning() {
  const router = useRouter();
  const { roles, can } = useSession();
  const [events, setEvents] = useState<Permanence[] | null>(null);
  const [mine, setMine] = useState<MyRegistration[]>([]);
  /** Managers: registrations and withdrawals asked after the deadline, on slots they may handle. */
  const [requests, setRequests] = useState<PlanningRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const wide = useWide();
  const listColumn = useListColumn(420);
  const [registering, setRegistering] = useState<string | null>(null);
  /** When the list was read: "today" and the deadlines are judged from there. */
  const [loadedAt, setLoadedAt] = useState(0);
  const [month, setMonth] = useState<Date | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, regs, inbox] = await Promise.all([
        api<{ events: Permanence[] }>('/v1/events'),
        api<{ registrations: MyRegistration[] }>('/v1/events/registrations/mine'),
        // Older servers have no such route: no requests then
        api<{ requests: PlanningRequest[] }>('/v1/events/requests').catch(() => ({ requests: [] })),
      ]);
      setEvents(list.events ?? []);
      setMine(regs.registrations ?? []);
      setRequests(inbox.requests ?? []);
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
    if (regs.some(r => r.status === 'confirmed' && r.withdrawalRequested)) return 'leaving' as const;
    if (regs.some(r => r.status === 'confirmed')) return 'confirmed' as const;
    if (regs.some(r => r.status === 'pending')) return 'pending' as const;
    return null;
  }, [mine]);

  /** The slots of a permanence that need me: my role, below its target. */
  const openSlotsFor = useCallback(
    (e: Permanence) => (can('permanence.register') ? e.roleSlots.filter(s => roles.includes(s.role) && missingFor(s) > 0) : []),
    [roles, can],
  );

  const { marks, byDay, upcomingMine } = useMemo(() => {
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
    return { marks, byDay, upcomingMine };
  }, [events, statusOf, openSlotsFor, loadedAt]);

  /** Accept or refuse a request without opening its permanence. */
  const answer = (r: PlanningRequest) => {
    const join = r.kind === 'join';
    const run = async (accept: boolean) => {
      try {
        await (join
          ? api(`/v1/events/registrations/${encodeURIComponent(r.registrationId)}/status`, { body: { status: accept ? 'confirmed' : 'rejected' } })
          : api(`/v1/events/registrations/${encodeURIComponent(r.registrationId)}/withdrawal`, { body: { decision: accept ? 'approve' : 'refuse' } }));
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        await load();
      } catch (err) {
        Alert.alert('Demande non traitée', refusal(err));
      }
    };
    Alert.alert(
      join ? `Inscrire ${r.user.name} ?` : `Laisser ${r.user.name} se retirer ?`,
      `${formatDay(r.event.start)}, ${formatRange(r.event.start, r.event.end)}\n${slotTitle(r.slot)} · ${r.slot.registrationsCount}/${r.slot.goalCount}`,
      [
        { text: join ? 'Accepter' : 'Accepter le retrait', onPress: () => void run(true) },
        { text: join ? 'Refuser' : 'Garder inscrit·e', style: 'destructive', onPress: () => void run(false) },
        { text: 'Voir la permanence', onPress: () => router.push({ pathname: '/permanence/[id]', params: { id: r.event.id } }) },
        { text: 'Annuler', style: 'cancel' },
      ],
    );
  };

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
            Alert.alert('Inscription impossible', refusal(err));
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

  const refresher = <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />;
  const headerButton = (
    <>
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
    </>
  );
  const statusView = (
    <>
      {error && <EmptyState title="Erreur" message={error} />}
      {events === null && !error && <ActivityIndicator style={styles.loading} />}
    </>
  );
  const requestsView = (
    <>
      {requests.length > 0 && (
        <Section title={`${requests.length} demande${requests.length > 1 ? 's' : ''} à traiter`}>
          {requests.map(r => (
            <Row
              key={r.registrationId}
              title={`${r.user.name} ${r.kind === 'join' ? 'souhaite s’inscrire' : 'souhaite se retirer'}`}
              subtitle={`${formatShortDay(r.event.start)} · ${slotTitle(r.slot)} · ${r.slot.registrationsCount}/${r.slot.goalCount}`}
              accessory={<Badge label={r.kind === 'join' ? 'Inscription' : 'Retrait'} tone="pending" />}
              onPress={() => answer(r)}
              accessibilityHint="Accepter ou refuser"
            />
          ))}
        </Section>
      )}
    </>
  );
  const calendarView = (
    <>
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
    </>
  );
  const dayView = (
    <>
      {events !== null && selectedDay && (
        <Section title={formatDay(new Date(`${selectedDay}T12:00:00`))}>
          {dayEvents.length === 0 ? (
            <Row title="Aucune permanence ce jour-là" />
          ) : dayEvents.map(e => {
            const status = statusOf(e.id);
            const over = new Date(e.end).getTime() < loadedAt;
            const open = !over && !status ? openSlotsFor(e) : [];
            const missing = e.roleSlots.reduce((n, s) => n + missingFor(s), 0);
            return (
              <Row
                key={e.id}
                title={e.title}
                subtitle={`${formatRange(e.start, e.end)} · ${over ? 'terminée' : missing > 0 ? `il manque ${missing} personne${missing > 1 ? 's' : ''}` : 'objectif atteint'}`}
                accessory={
                  status ? (
                    <Badge label={BADGES[status]} tone={status} />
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
    </>
  );
  const upcomingView = (
    <>
      {upcomingMine.length > 0 && (
        <Section title="Mes prochaines permanences">
          {upcomingMine.map(e => (
            <Row
              key={e.id}
              title={e.title}
              subtitle={`${formatShortDay(e.start)} · ${formatRange(e.start, e.end)}`}
              accessory={(() => {
                const status = statusOf(e.id);
                return status && status !== 'confirmed' ? <Badge label={BADGES[status]} tone={status} /> : undefined;
              })()}
              onPress={() => router.push({ pathname: '/permanence/[id]', params: { id: e.id } })}
            />
          ))}
        </Section>
      )}
    </>
  );

  // Large screen: the calendar and what to answer on the left, the chosen day on the right
  if (wide) {
    return (
      <View style={styles.split}>
        {headerButton}
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          style={[styles.sidebar, listColumn]}
          refreshControl={refresher}>
          {statusView}
          {requestsView}
          {calendarView}
          {upcomingView}
        </ScrollView>
        <ScrollView contentInsetAdjustmentBehavior="automatic" style={styles.dayPane} contentContainerStyle={readable}>
          {dayView}
        </ScrollView>
      </View>
    );
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={readable}
      refreshControl={refresher}>
      {headerButton}
      {statusView}
      {requestsView}
      {calendarView}
      {dayView}
      {upcomingView}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  split: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: colors.background,
  },
  sidebar: {
    flexGrow: 0,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.separator,
  },
  dayPane: {
    flex: 1,
  },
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
