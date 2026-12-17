import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { EmptyState, Section } from '@/components/grouped';
import { colors, SOLAR_GREEN } from '@/constants/colors';
import { api, ApiError } from '@/lib/api';
import { formatSpan } from '@/lib/format';

/** GET /v1/admin/stats: the website's Statistiques page. */
interface StatsResponse {
  volume: number;
  totalDuration: number;
  totalVolunteerSeconds: number;
  categoryCounts: Record<string, number>;
  feedbackStats: Record<string, Record<string, number>>;
  timeSeries: { date: string; volume: number; duration: number; volunteer: number }[];
}

type PeriodId = 'month' | 'quarter' | 'year';
type Interval = 'day' | 'week' | 'month';
type Grouping = 'auto' | Interval;

/** The periods offered. */
const PERIODS: { id: PeriodId; label: string; start: (now: Date) => Date }[] = [
  { id: 'month', label: 'Ce mois-ci', start: now => new Date(now.getFullYear(), now.getMonth(), 1) },
  { id: 'quarter', label: '3 mois', start: now => new Date(now.getFullYear(), now.getMonth() - 2, 1) },
  { id: 'year', label: '12 mois', start: now => new Date(now.getFullYear(), now.getMonth() - 11, 1) },
];

/** How the chart groups the écoutes: Automatique follows the length of the period. */
const GROUPINGS: { id: Grouping; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'day', label: 'Jour' },
  { id: 'week', label: 'Semaine' },
  { id: 'month', label: 'Mois' },
];

/** A bar a day up to about a month, a week up to about six months, then a month: what fits a phone. */
export function autoInterval(start: Date, end: Date): Interval {
  const days = (end.getTime() - start.getTime()) / 86_400_000;
  if (days <= 35) return 'day';
  if (days <= 186) return 'week';
  return 'month';
}

const INTERVAL_NAMES: Record<Interval, string> = { day: 'jour', week: 'semaine', month: 'mois' };

/** The questionnaire the person may answer at the end of an écoute. */
const FEEDBACK: Record<string, string> = {
  feeling: 'Ressenti après l’écoute',
  age: 'Âge',
  gender: 'Genre',
  previouslyOpened: 'A déjà ouvert une écoute',
  previouslyAtTrefle: 'Déjà venu·e au Trèfle',
  location: 'Lieu',
  region: 'Région',
};

/** The period's first day, and the step of its chart. */
function query(period: (typeof PERIODS)[number], grouping: Grouping, now = new Date()) {
  const start = period.start(now);
  return { start, end: now, interval: grouping === 'auto' ? autoInterval(start, now) : grouping };
}

async function fetchStats(period: (typeof PERIODS)[number], grouping: Grouping): Promise<{ stats: StatsResponse } | { error: string }> {
  const { start, end, interval } = query(period, grouping);
  try {
    const stats = await api<StatsResponse>(`/v1/admin/stats?start=${isoDay(start)}&end=${encodeURIComponent(end.toISOString())}&interval=${interval}`);
    return { stats };
  } catch (e) {
    return { error: e instanceof ApiError && e.status === 403 ? 'Votre rôle ne permet pas de voir les statistiques.' : 'Impossible de charger les statistiques.' };
  }
}

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** A bar's date under the chart: the month too, once the days run over several months. */
const pointLabel = (date: string, interval: string, count: number) => {
  const d = new Date(`${date}T12:00:00`);
  return interval === 'month'
    ? d.toLocaleDateString('fr-FR', { month: 'short' })
    : d.toLocaleDateString('fr-FR', { day: 'numeric', month: interval === 'week' || count > 31 ? 'short' : undefined });
};

/**
 * The association's activity, as the website's Statistiques, for those who may see it: the figures
 * of the period, the écoutes over time, their categories and what people answered afterwards.
 * A large-screen tab (iPad, tablets, Chromebooks); on phones, from Paramètres › Administration.
 */
export function Stats() {
  const [period, setPeriod] = useState<PeriodId>('month');
  // Kept from one period to the next: Automatique adapts to each
  const [grouping, setGrouping] = useState<Grouping>('auto');
  // Kept with its period and grouping: another choice shows the loading until its own figures arrive
  const [loaded, setLoaded] = useState<{ key: string; stats: StatsResponse } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const current = PERIODS.find(p => p.id === period)!;
  const interval = query(current, grouping).interval;
  const key = `${period}:${interval}`;

  const stats = loaded?.key === key ? loaded.stats : null;

  const load = useCallback(() => fetchStats(current, grouping).then(res => {
    if ('error' in res) setError(res.error);
    else {
      setLoaded({ key, stats: res.stats });
      setError(null);
    }
  }), [current, grouping, key]);

  useEffect(() => {
    let active = true;
    void fetchStats(current, grouping).then(res => {
      if (!active) return;
      if ('error' in res) setError(res.error);
      else setLoaded({ key, stats: res.stats });
    });
    return () => {
      active = false;
    };
  }, [current, grouping, key]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const categories = Object.entries(stats?.categoryCounts ?? {}).sort((a, b) => b[1] - a[1]);
  const feedback = Object.entries(FEEDBACK)
    .map(([key, title]) => [title, Object.entries(stats?.feedbackStats?.[key] ?? {}).sort((a, b) => b[1] - a[1])] as const)
    .filter(([, values]) => values.length > 0);

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}>
      <View style={styles.periods} accessibilityRole="tablist">
        {PERIODS.map(p => (
          <Pressable
            key={p.id}
            onPress={() => setPeriod(p.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected: p.id === period }}
            style={[styles.period, p.id === period && styles.periodOn]}>
            <Text style={[styles.periodText, p.id === period && styles.periodTextOn]}>{p.label}</Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.groupings} accessibilityRole="radiogroup" accessibilityLabel="Regrouper les écoutes">
        <Text style={styles.groupingsLabel}>Par</Text>
        <View style={styles.segments}>
          {GROUPINGS.map(g => {
            const on = g.id === grouping;
            return (
              <Pressable
                key={g.id}
                onPress={() => setGrouping(g.id)}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={g.id === 'auto' ? `Automatique, par ${INTERVAL_NAMES[interval]}` : g.label}
                style={[styles.segment, on && styles.segmentOn]}>
                <Text style={[styles.segmentText, on && styles.segmentTextOn]} numberOfLines={1}>{g.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {error && <EmptyState title="Erreur" message={error} />}
      {!stats && !error && <ActivityIndicator style={styles.loading} />}

      {stats && (
        <>
          <View style={styles.figures}>
            <Figure label="Écoutes" value={String(stats.volume)} />
            <Figure label="Temps d’écoute" value={formatSpan(stats.totalDuration)} />
            <Figure label="Durée moyenne" value={stats.volume ? formatSpan(stats.totalDuration / stats.volume) : '—'} />
            <Figure label="Bénévolat (permanences)" value={formatSpan(stats.totalVolunteerSeconds)} />
          </View>

          <Section title={`Écoutes par ${INTERVAL_NAMES[interval]}`}>
            <Chart points={stats.timeSeries} interval={interval} />
          </Section>

          <View style={styles.columns}>
            <View style={styles.column}>
              <Section title="Catégories">
                {categories.length ? <Bars values={categories} /> : <Text style={styles.none}>Aucune catégorie sur la période.</Text>}
              </Section>
            </View>
            <View style={styles.column}>
              {feedback.length === 0 ? (
                <Section title="Retours des personnes">
                  <Text style={styles.none}>Aucun questionnaire rempli sur la période.</Text>
                </Section>
              ) : feedback.map(([title, values]) => (
                <Section key={title} title={title}>
                  <Bars values={values} />
                </Section>
              ))}
            </View>
          </View>
        </>
      )}
    </ScrollView>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.figure} accessible accessibilityLabel={`${label} : ${value}`}>
      <Text style={styles.figureValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      <Text style={styles.figureLabel}>{label}</Text>
    </View>
  );
}

/** Écoutes per day, week or month, as bars. */
function Chart({ points, interval }: { points: StatsResponse['timeSeries']; interval: string }) {
  const max = Math.max(1, ...points.map(p => p.volume));
  // A label under every bar would overlap: about eight of them
  const every = Math.max(1, Math.ceil(points.length / 8));
  // A bar a day over a year: no gap between them, and their values only above the highest
  const gap = points.length > 60 ? 0 : points.length > 31 ? 1 : 3;
  const showValues = points.length <= 31;
  return (
    <View style={styles.chart} accessible accessibilityLabel={`${points.reduce((n, p) => n + p.volume, 0)} écoutes sur la période`}>
      <View style={[styles.chartBars, { gap }]}>
        {points.map(p => (
          <View key={p.date} style={styles.chartSlot}>
            {p.volume > 0 && (showValues || p.volume === max) && <Text style={styles.chartValue} numberOfLines={1}>{p.volume}</Text>}
            <View style={[styles.chartBar, { height: `${(p.volume / max) * 100}%` }]} />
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

/** Answers or categories, most frequent first, with their share. */
function Bars({ values }: { values: readonly (readonly [string, number])[] }) {
  const total = values.reduce((n, [, v]) => n + v, 0) || 1;
  const max = Math.max(1, ...values.map(([, v]) => v));
  return (
    <View style={styles.bars}>
      {values.map(([label, value]) => (
        <View key={label} style={styles.barRow} accessible accessibilityLabel={`${label} : ${value}`}>
          <View style={styles.barHead}>
            <Text style={styles.barLabel} numberOfLines={1}>{label}</Text>
            <Text style={styles.barValue}>{value} · {Math.round((value / total) * 100)} %</Text>
          </View>
          <View style={styles.barTrack}>
            <View style={[styles.barFill, { width: `${(value / max) * 100}%` }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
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
  periods: {
    flexDirection: 'row',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 16,
  },
  period: {
    flexGrow: 1,
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.card,
  },
  periodOn: {
    backgroundColor: SOLAR_GREEN,
  },
  periodText: {
    fontSize: 15,
    color: colors.label,
  },
  periodTextOn: {
    fontWeight: '600',
    color: colors.onAccent,
  },
  groupings: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: -6,
    marginBottom: 16,
  },
  groupingsLabel: {
    fontSize: 15,
    color: colors.secondaryLabel,
  },
  segments: {
    flex: 1,
    maxWidth: 420,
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
