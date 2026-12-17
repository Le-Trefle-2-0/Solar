import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, SOLAR_GREEN } from '@/constants/colors';

/**
 * What the Statistiques and Audience du site screens share: the choice of period and of grouping,
 * the figures, the chart of bars over time and the rankings.
 */

export type Interval = 'day' | 'week' | 'month';
export type Grouping = 'auto' | Interval;

/** How a chart groups its figures: Auto follows the length of the period. */
export const GROUPINGS: { id: Grouping; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'day', label: 'Jour' },
  { id: 'week', label: 'Semaine' },
  { id: 'month', label: 'Mois' },
];

export const INTERVAL_NAMES: Record<Interval, string> = { day: 'jour', week: 'semaine', month: 'mois' };

/** A bar a day up to about a month, a week up to about six months, then a month: what fits a phone. */
export function autoInterval(start: Date, end: Date): Interval {
  const days = (end.getTime() - start.getTime()) / 86_400_000;
  if (days <= 35) return 'day';
  if (days <= 186) return 'week';
  return 'month';
}

export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** A point of a chart: its first day (YYYY-MM-DD) and its figure. */
export type ChartPoint = { date: string; value: number };

/**
 * Days added up by week (from Monday) or by month, for a chart the server sends day by day. Every
 * day of the period is expected, empty ones at 0.
 */
export function groupDays(days: ChartPoint[], interval: Interval): ChartPoint[] {
  if (interval === 'day') return days;
  const groups = new Map<string, number>();
  for (const d of days) {
    const date = new Date(`${d.date}T12:00:00`);
    if (interval === 'week') date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    else date.setDate(1);
    const key = isoDay(date);
    groups.set(key, (groups.get(key) ?? 0) + d.value);
  }
  return [...groups].map(([date, value]) => ({ date, value }));
}

/** A row of choices, one of them on: the periods. */
export function Chips<T extends string | number>({ options, value, onChange }: {
  options: { id: T; label: string; name?: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <View style={styles.chips} accessibilityRole="tablist">
      {options.map(o => (
        <Pressable
          key={String(o.id)}
          onPress={() => onChange(o.id)}
          accessibilityRole="tab"
          accessibilityLabel={o.name}
          accessibilityState={{ selected: o.id === value }}
          style={[styles.chip, o.id === value && styles.chipOn]}>
          <Text style={[styles.chipText, o.id === value && styles.chipTextOn]} numberOfLines={1}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A segmented control, with a word before it. */
export function Segments<T extends string>({ label, name, options, value, onChange }: {
  label?: string;
  name: string;
  options: { id: T; label: string; name?: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <View style={styles.segmentsRow} accessibilityRole="radiogroup" accessibilityLabel={name}>
      {label && <Text style={styles.segmentsLabel}>{label}</Text>}
      <View style={styles.segments}>
        {options.map(o => {
          const on = o.id === value;
          return (
            <Pressable
              key={o.id}
              onPress={() => onChange(o.id)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={o.name ?? o.label}
              style={[styles.segment, on && styles.segmentOn]}>
              <Text style={[styles.segmentText, on && styles.segmentTextOn]} numberOfLines={1}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** The grouping of a chart: Auto, Jour, Semaine, Mois. */
export function GroupingControl({ value, interval, onChange }: { value: Grouping; interval: Interval; onChange: (g: Grouping) => void }) {
  return (
    <Segments
      label="Par"
      name="Regrouper par"
      value={value}
      onChange={onChange}
      options={GROUPINGS.map(g => ({ ...g, name: g.id === 'auto' ? `Automatique, par ${INTERVAL_NAMES[interval]}` : g.label }))}
    />
  );
}

export function Figures({ children }: { children: ReactNode }) {
  return <View style={styles.figures}>{children}</View>;
}

/** A figure of the period, with a line under it (a comparison, a detail). */
export function Figure({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <View style={styles.figure} accessible accessibilityLabel={`${label} : ${value}`}>
      <Text style={styles.figureValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      <Text style={styles.figureLabel}>{label}</Text>
      {children}
    </View>
  );
}

/** The change from the period before, in green or red: nothing without a figure to compare. */
export function Variation({ now, before }: { now: number; before: number }) {
  if (!before) return null;
  const change = (now - before) / before;
  if (Math.abs(change) < 0.005) return <Text style={styles.variation}>stable</Text>;
  const up = change > 0;
  return (
    <Text style={[styles.variation, { color: up ? colors.success : colors.danger }]} accessibilityLabel={`${up ? 'plus' : 'moins'} ${Math.abs(Math.round(change * 100))} % par rapport à la période précédente`}>
      {up ? '▲ +' : '▼ −'}{Math.abs(Math.round(change * 100))} %
    </Text>
  );
}

/** A bar's date under the chart: the month too, once the days run over several months. */
function pointLabel(date: string, interval: Interval | 'hour', count: number) {
  if (interval === 'hour') return `${date} h`;
  const d = new Date(`${date}T12:00:00`);
  return interval === 'month'
    ? d.toLocaleDateString('fr-FR', { month: 'short' })
    : d.toLocaleDateString('fr-FR', { day: 'numeric', month: interval === 'week' || count > 31 ? 'short' : undefined });
}

/** Figures over time (or over the hours of the day), as bars. */
export function BarChart({ points, interval, unit }: { points: ChartPoint[]; interval: Interval | 'hour'; unit: string }) {
  const max = Math.max(1, ...points.map(p => p.value));
  // A label under every bar would overlap: about eight of them
  const every = Math.max(1, Math.ceil(points.length / 8));
  // A bar a day over a year: no gap between them, and their values only above the highest
  const gap = points.length > 60 ? 0 : points.length > 31 ? 1 : 3;
  const showValues = points.length <= 20;
  return (
    <View style={styles.chart} accessible accessibilityLabel={`${points.reduce((n, p) => n + p.value, 0)} ${unit} sur la période`}>
      <View style={[styles.chartBars, { gap }]}>
        {points.map(p => (
          <View key={p.date} style={styles.chartSlot}>
            {p.value > 0 && (showValues || p.value === max) && <Text style={styles.chartValue} numberOfLines={1}>{p.value}</Text>}
            <View style={[styles.chartBar, { height: `${(p.value / max) * 100}%` }]} />
          </View>
        ))}
      </View>
      <View style={styles.chartLabels}>
        {/* One label for every few bars, as wide as those bars */}
        {points.filter((_, i) => i % every === 0).map((p, n) => {
          const span = Math.min(every, points.length - n * every);
          // A last label with too little room under it would be cut: left blank
          return (
            <Text key={p.date} style={[styles.chartLabel, { flex: span }]} numberOfLines={1}>
              {span < every / 2 ? '' : pointLabel(p.date, interval, points.length)}
            </Text>
          );
        })}
      </View>
    </View>
  );
}

export type RankingRow = { label: string; count: number; detail?: string };

/** A ranking, most frequent first, with its share of the total (by default, of the rows). */
export function Ranking({ rows, total, empty = 'Aucune donnée sur la période.' }: { rows: RankingRow[]; total?: number; empty?: string }) {
  if (!rows.length) return <None>{empty}</None>;
  const sum = total || rows.reduce((n, r) => n + r.count, 0) || 1;
  const max = Math.max(1, ...rows.map(r => r.count));
  return (
    <View style={styles.bars}>
      {rows.map(r => (
        <View key={r.label} style={styles.barRow} accessible accessibilityLabel={`${r.label} : ${r.count}${r.detail ? `, ${r.detail}` : ''}`}>
          <View style={styles.barHead}>
            <Text style={styles.barLabel} numberOfLines={2}>{r.label}</Text>
            <Text style={styles.barValue}>{r.count.toLocaleString('fr-FR')} · {Math.round((r.count / sum) * 100)} %</Text>
          </View>
          {r.detail && <Text style={styles.barDetail} numberOfLines={2}>{r.detail}</Text>}
          <View style={styles.barTrack}>
            <View style={[styles.barFill, { width: `${(r.count / max) * 100}%` }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function None({ children }: { children: ReactNode }) {
  return <Text style={styles.none}>{children}</Text>;
}

/** Two columns on a tablet, one under the other on a phone. */
export function Columns({ children }: { children: ReactNode }) {
  return <View style={styles.columns}>{children}</View>;
}

export function Column({ children }: { children: ReactNode }) {
  return <View style={styles.column}>{children}</View>;
}

export const statsStyles = StyleSheet.create({
  content: {
    paddingTop: 8,
    paddingBottom: 32,
    width: '100%',
    maxWidth: 1100,
    alignSelf: 'center',
  },
  loading: {
    marginVertical: 32,
  },
  note: {
    marginHorizontal: 16,
    marginTop: 8,
    fontSize: 13,
    color: colors.secondaryLabel,
  },
});

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 16,
  },
  chip: {
    flexGrow: 1,
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.card,
  },
  chipOn: {
    backgroundColor: SOLAR_GREEN,
  },
  chipText: {
    fontSize: 15,
    color: colors.label,
  },
  chipTextOn: {
    fontWeight: '600',
    color: colors.onAccent,
  },
  segmentsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: -6,
    marginBottom: 16,
  },
  segmentsLabel: {
    fontSize: 15,
    color: colors.secondaryLabel,
  },
  segments: {
    flex: 1,
    maxWidth: 520,
    flexDirection: 'row',
    padding: 2,
    borderRadius: 9,
    borderCurve: 'continuous',
    backgroundColor: colors.card,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderRadius: 7,
    borderCurve: 'continuous',
  },
  segmentOn: {
    backgroundColor: colors.separator,
  },
  segmentText: {
    fontSize: 13,
    color: colors.label,
  },
  segmentTextOn: {
    fontWeight: '600',
  },
  figures: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginHorizontal: 16,
    marginBottom: 24,
  },
  figure: {
    flexGrow: 1,
    // Two a row on a phone, four on a tablet
    flexBasis: 140,
    padding: 16,
    borderRadius: 12,
    borderCurve: 'continuous',
    backgroundColor: colors.card,
    gap: 4,
  },
  figureValue: {
    fontSize: 28,
    fontWeight: '700',
    color: colors.label,
    fontVariant: ['tabular-nums'],
  },
  figureLabel: {
    fontSize: 14,
    color: colors.secondaryLabel,
  },
  variation: {
    fontSize: 13,
    color: colors.secondaryLabel,
    fontVariant: ['tabular-nums'],
  },
  chart: {
    padding: 16,
    gap: 6,
  },
  chartBars: {
    height: 180,
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  chartSlot: {
    flex: 1,
    height: '100%',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  chartValue: {
    // Wider than a thin bar, centred over it
    width: 32,
    textAlign: 'center',
    fontSize: 10,
    color: colors.secondaryLabel,
    marginBottom: 2,
  },
  chartBar: {
    width: '100%',
    minHeight: 2,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
    backgroundColor: SOLAR_GREEN,
  },
  chartLabels: {
    flexDirection: 'row',
  },
  chartLabel: {
    flex: 1,
    fontSize: 10,
    color: colors.secondaryLabel,
    overflow: 'visible',
  },
  columns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  column: {
    flexGrow: 1,
    flexBasis: 360,
  },
  none: {
    padding: 16,
    fontSize: 15,
    color: colors.secondaryLabel,
  },
  bars: {
    padding: 16,
    gap: 12,
  },
  barRow: {
    gap: 4,
  },
  barHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  barLabel: {
    flex: 1,
    fontSize: 15,
    color: colors.label,
  },
  barDetail: {
    fontSize: 13,
    color: colors.secondaryLabel,
  },
  barValue: {
    fontSize: 14,
    color: colors.secondaryLabel,
    fontVariant: ['tabular-nums'],
  },
  barTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.separator,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 4,
    backgroundColor: SOLAR_GREEN,
  },
});
