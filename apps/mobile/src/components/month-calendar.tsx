import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, SOLAR_GREEN } from '@/constants/colors';

/** A day's key, in local time: "2026-11-29". */
export const dayKey = (date: Date | string | number) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** What a day holds: one of my registrations, a permanence with room for me, or other permanences. */
export type DayMark = 'mine' | 'open' | 'other';

const WEEKDAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const monthTitle = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });
const dayLabel = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

const MARK_LABEL: Record<DayMark, string> = {
  mine: 'vous êtes inscrit·e',
  open: 'places libres',
  other: 'permanence',
};

/** Weeks of the month, Monday first, padded with nulls. */
function weeksOf(month: Date): (Date | null)[][] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7; // Monday = 0
  const cells: (Date | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: days }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1)),
  ];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

/**
 * A month, like the system calendar: a dot under days with permanences (green when you are
 * registered), the selected day filled.
 */
export function MonthCalendar({ month, selected, today, marks, onSelect, onChangeMonth }: {
  /** Any day of the month to show. */
  month: Date;
  selected: string;
  today: string;
  marks: Map<string, DayMark>;
  onSelect: (key: string) => void;
  onChangeMonth: (delta: -1 | 1) => void;
}) {
  const title = monthTitle.format(month);
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">{title.charAt(0).toUpperCase() + title.slice(1)}</Text>
        <View style={styles.arrows}>
          <Pressable onPress={() => onChangeMonth(-1)} accessibilityRole="button" accessibilityLabel="Mois précédent" hitSlop={10}>
            <SymbolView name={{ ios: 'chevron.left', android: 'chevron_left' }} size={20} tintColor={colors.label} />
          </Pressable>
          <Pressable onPress={() => onChangeMonth(1)} accessibilityRole="button" accessibilityLabel="Mois suivant" hitSlop={10}>
            <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right' }} size={20} tintColor={colors.label} />
          </Pressable>
        </View>
      </View>

      <View style={styles.week}>
        {WEEKDAYS.map((d, i) => (
          <Text key={i} style={styles.weekday} importantForAccessibility="no" accessibilityElementsHidden>{d}</Text>
        ))}
      </View>

      {weeksOf(month).map((week, w) => (
        <View key={w} style={styles.week}>
          {week.map((day, i) => {
            if (!day) return <View key={i} style={styles.cell} />;
            const key = dayKey(day);
            const mark = marks.get(key);
            const isSelected = key === selected;
            const isToday = key === today;
            return (
              <Pressable
                key={i}
                style={styles.cell}
                onPress={() => onSelect(key)}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={`${dayLabel.format(day)}${isToday ? ", aujourd'hui" : ''}${mark ? `, ${MARK_LABEL[mark]}` : ''}`}>
                <View style={[styles.day, isSelected && styles.daySelected]}>
                  <Text style={[styles.dayText, isToday && styles.today, isSelected && styles.dayTextSelected]}>{day.getDate()}</Text>
                </View>
                <View style={[styles.dot, mark === 'mine' ? styles.dotMine : mark ? styles.dotOther : styles.dotNone]} />
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginBottom: 24,
    paddingHorizontal: 8,
    paddingTop: 12,
    paddingBottom: 6,
    backgroundColor: colors.card,
    borderRadius: 16,
    borderCurve: 'continuous',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    marginBottom: 8,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.label,
  },
  arrows: {
    flexDirection: 'row',
    gap: 24,
  },
  week: {
    flexDirection: 'row',
  },
  weekday: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '600',
    color: colors.tertiaryLabel,
    marginBottom: 4,
  },
  cell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 3,
    minHeight: 44,
  },
  day: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  daySelected: {
    backgroundColor: SOLAR_GREEN,
  },
  dayText: {
    fontSize: 17,
    color: colors.label,
    fontVariant: ['tabular-nums'],
  },
  today: {
    fontWeight: '700',
    color: colors.success,
  },
  dayTextSelected: {
    color: colors.onAccent,
    fontWeight: '600',
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    marginTop: 2,
  },
  dotMine: {
    backgroundColor: colors.success,
  },
  dotOther: {
    backgroundColor: colors.tertiaryLabel,
  },
  dotNone: {
    backgroundColor: 'transparent',
  },
});
