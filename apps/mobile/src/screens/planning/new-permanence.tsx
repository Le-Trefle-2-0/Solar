import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { SegmentedControl } from '@expo/ui/community/segmented-control';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Row, Section } from '@/components/grouped';
import { colors, SOLAR_GREEN } from '@/constants/colors';
import { readable } from '@/lib/layout';
import { api, ApiError } from '@/lib/api';
import { formatDay } from '@/lib/format';

type Part = 'first' | 'second' | undefined;
interface SlotDraft {
  role: string;
  goalCount: number;
  part: Part;
}

const PARTS: { label: string; value: Part }[] = [
  { label: 'Entière', value: undefined },
  { label: '1re partie', value: 'first' },
  { label: '2e partie', value: 'second' },
];

/** A day at the hour and minute of `time`. */
const at = (day: Date, time: Date) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.getHours(), time.getMinutes(), 0, 0);
const atHour = (hour: number) => new Date(2000, 0, 1, hour, 0, 0, 0);

/** A series stops here, so a wrong "until" date cannot create months of permanences. */
const MAX_SERIES = 62;

/** Creating permanences (permanence.open), like the website's form: one, or one per day until a date. */
export function NewPermanence({ day }: { day?: string }) {
  const router = useRouter();
  const [date, setDate] = useState(() => (day ? new Date(`${day}T12:00:00`) : new Date()));
  const [startTime, setStartTime] = useState(() => atHour(20));
  const [endTime, setEndTime] = useState(() => atHour(23));
  const [title, setTitle] = useState('Permanence');
  const [repeat, setRepeat] = useState(false);
  const [until, setUntil] = useState(() => new Date(date.getTime() + 6 * 24 * 3600 * 1000));
  const [slots, setSlots] = useState<SlotDraft[] | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  // The default slots set in Solar's settings, and the roles to choose from
  useEffect(() => {
    let active = true;
    void Promise.all([
      api<{ slots: SlotDraft[] }>('/v1/events/default-slots').catch(() => ({ slots: [] as SlotDraft[] })),
      api<{ roles: { name: string }[] }>('/v1/admin/roles').catch(() => ({ roles: [] as { name: string }[] })),
    ]).then(([defaults, list]) => {
      if (!active) return;
      setSlots(defaults.slots.map(s => ({ role: s.role, goalCount: Math.max(1, Number(s.goalCount) || 1), part: s.part ?? undefined })));
      setRoles(list.roles.map(r => r.name));
    });
    return () => {
      active = false;
    };
  }, []);

  const start = at(date, startTime);
  const sameDayEnd = at(date, endTime);
  // An end before the start is the next day (a permanence through the night)
  const overnight = sameDayEnd.getTime() <= start.getTime();

  const updateSlot = (index: number, change: Partial<SlotDraft>) =>
    setSlots(prev => prev && prev.map((s, i) => (i === index ? { ...s, ...change } : s)));

  const chooseRole = (onChosen: (role: string) => void) => {
    if (roles.length === 0) return Alert.alert('Aucun rôle', 'La liste des rôles n’a pas pu être chargée.');
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: 'Rôle du créneau', options: [...roles, 'Annuler'], cancelButtonIndex: roles.length },
        index => {
          if (index < roles.length) onChosen(roles[index]);
        },
      );
    } else {
      Alert.alert('Rôle du créneau', undefined, [
        ...roles.slice(0, 3).map(r => ({ text: r, onPress: () => onChosen(r) })),
        { text: 'Annuler', style: 'cancel' as const },
      ]);
    }
  };

  const days = (() => {
    if (!repeat) return [date];
    const out: Date[] = [];
    for (let d = new Date(date); d <= until && out.length < MAX_SERIES; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12)) out.push(d);
    return out;
  })();

  const create = async () => {
    if (!slots || slots.length === 0) return Alert.alert('Aucun créneau', 'Ajoutez au moins un créneau.');
    if (!title.trim()) return Alert.alert('Titre manquant', 'Donnez un titre à la permanence.');
    setCreating(true);
    let created = 0;
    try {
      for (const d of days) {
        const s = at(d, startTime);
        let e = at(d, endTime);
        if (e.getTime() <= s.getTime()) e = new Date(e.getTime() + 24 * 3600 * 1000);
        await api('/v1/events', {
          body: { title: title.trim(), description: title.trim(), start: s.toISOString(), end: e.toISOString(), roleSlots: slots },
        });
        created++;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (err) {
      Alert.alert(
        'Création impossible',
        `${created > 0 ? `${created} permanence${created > 1 ? 's' : ''} créée${created > 1 ? 's' : ''}, puis : ` : ''}${
          err instanceof ApiError && !/^Erreur \d+$/.test(err.message) ? err.message : 'réessayez dans un instant.'}`,
      );
    } finally {
      setCreating(false);
    }
  };

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={[styles.content, readable]} keyboardShouldPersistTaps="handled">
      <Stack.Screen
        options={{
          title: 'Nouvelle permanence',
          headerLeft: () => (
            <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={8}>
              <Text style={styles.headerButton}>Annuler</Text>
            </Pressable>
          ),
          headerRight: () =>
            creating ? <ActivityIndicator /> : (
              <Pressable onPress={() => void create()} accessibilityRole="button" hitSlop={8} disabled={!slots?.length}>
                <Text style={[styles.headerButton, styles.headerButtonStrong, !slots?.length && { opacity: 0.4 }]}>Créer</Text>
              </Pressable>
            ),
        }}
      />

      <Section>
        <View style={styles.field}>
          <TextInput
            style={styles.input}
            value={title}
            onChangeText={setTitle}
            placeholder="Titre"
            placeholderTextColor={colors.tertiaryLabel}
            accessibilityLabel="Titre"
          />
        </View>
      </Section>

      <Section footer={overnight ? 'La fin est avant le début : la permanence se termine le lendemain.' : undefined}>
        <View style={styles.field}>
          <Text style={styles.label}>Date</Text>
          <DateTimePicker value={date} mode="date" display="compact" locale="fr-FR" accentColor={SOLAR_GREEN} onValueChange={(_, d) => setDate(d)} />
        </View>
        <View style={styles.field}>
          <Text style={styles.label}>Début</Text>
          <DateTimePicker value={startTime} mode="time" display="compact" locale="fr-FR" is24Hour accentColor={SOLAR_GREEN} onValueChange={(_, d) => setStartTime(d)} />
        </View>
        <View style={styles.field}>
          <Text style={styles.label}>Fin{overnight ? ' (lendemain)' : ''}</Text>
          <DateTimePicker value={endTime} mode="time" display="compact" locale="fr-FR" is24Hour accentColor={SOLAR_GREEN} onValueChange={(_, d) => setEndTime(d)} />
        </View>
      </Section>

      <Section footer={repeat ? `${days.length} permanence${days.length > 1 ? 's' : ''}, du ${formatDay(date)} au ${formatDay(days[days.length - 1])}${days.length >= MAX_SERIES ? ` (${MAX_SERIES} au plus)` : ''}.` : undefined}>
        <View style={styles.field}>
          <Text style={styles.label}>Répéter chaque jour</Text>
          <Switch value={repeat} onValueChange={setRepeat} trackColor={{ true: SOLAR_GREEN }} accessibilityLabel="Répéter chaque jour" />
        </View>
        {repeat && (
          <View style={styles.field}>
            <Text style={styles.label}>Jusqu’au</Text>
            <DateTimePicker value={until} mode="date" display="compact" locale="fr-FR" minimumDate={date} accentColor={SOLAR_GREEN} onValueChange={(_, d) => setUntil(d)} />
          </View>
        )}
      </Section>

      <Section title="Créneaux" footer="Pré-remplis avec les créneaux par défaut des paramètres de Solar.">
        {slots === null ? (
          <Row title="Chargement…" />
        ) : (
          [
            ...slots.map((slot, i) => (
              <View key={i} style={styles.slot}>
                <View style={styles.slotHeader}>
                  <Pressable style={styles.role} onPress={() => chooseRole(role => updateSlot(i, { role }))} accessibilityRole="button" accessibilityLabel={`Rôle : ${slot.role || 'à choisir'}`}>
                    <Text style={[styles.roleText, !slot.role && { color: colors.tertiaryLabel }]} numberOfLines={1}>{slot.role || 'Choisir un rôle'}</Text>
                    <SymbolView name={{ ios: 'chevron.up.chevron.down', android: 'unfold_more' }} size={14} tintColor={colors.secondaryLabel} />
                  </Pressable>
                  <Pressable onPress={() => setSlots(prev => prev && prev.filter((_, j) => j !== i))} accessibilityRole="button" accessibilityLabel="Supprimer le créneau" hitSlop={8}>
                    <SymbolView name={{ ios: 'minus.circle.fill', android: 'remove_circle' }} size={22} tintColor={colors.danger} />
                  </Pressable>
                </View>
                <SegmentedControl
                  values={PARTS.map(p => p.label)}
                  selectedIndex={PARTS.findIndex(p => p.value === slot.part)}
                  onChange={e => updateSlot(i, { part: PARTS[e.nativeEvent.selectedSegmentIndex].value })}
                  accessibilityLabel="Partie de la permanence"
                />
                <View style={styles.counter}>
                  <Text style={styles.label}>Places</Text>
                  <View style={styles.stepper}>
                    <Pressable onPress={() => updateSlot(i, { goalCount: Math.max(1, slot.goalCount - 1) })} accessibilityRole="button" accessibilityLabel="Une place de moins" hitSlop={8}>
                      <SymbolView name={{ ios: 'minus.circle', android: 'remove' }} size={26} tintColor={colors.label} />
                    </Pressable>
                    <Text style={styles.count} accessibilityLabel={`${slot.goalCount} places`}>{slot.goalCount}</Text>
                    <Pressable onPress={() => updateSlot(i, { goalCount: Math.min(100, slot.goalCount + 1) })} accessibilityRole="button" accessibilityLabel="Une place de plus" hitSlop={8}>
                      <SymbolView name={{ ios: 'plus.circle', android: 'add' }} size={26} tintColor={colors.label} />
                    </Pressable>
                  </View>
                </View>
              </View>
            )),
            <Row
              key="add"
              title="Ajouter un créneau"
              icon={{ ios: 'plus.circle.fill', android: 'add_circle', color: colors.success }}
              chevron={false}
              onPress={() => chooseRole(role => setSlots(prev => [...(prev ?? []), { role, goalCount: 1, part: undefined }]))}
            />,
          ]
        )}
      </Section>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingTop: 16,
    paddingBottom: 40,
  },
  headerButton: {
    fontSize: 17,
    color: colors.label,
  },
  headerButtonStrong: {
    fontWeight: '600',
  },
  field: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  label: {
    fontSize: 17,
    color: colors.label,
  },
  input: {
    flex: 1,
    fontSize: 17,
    color: colors.label,
    paddingVertical: 8,
  },
  slot: {
    padding: 16,
    gap: 12,
  },
  slotHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  role: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  roleText: {
    flexShrink: 1,
    fontSize: 17,
    fontWeight: '600',
    color: colors.label,
  },
  counter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  count: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.label,
    minWidth: 24,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
});
