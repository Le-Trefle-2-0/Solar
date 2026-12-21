import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView } from 'react-native';

import { EmptyState, Section } from '@/components/grouped';
import {
  autoInterval, BarChart, Chips, Column, Columns, Figure, Figures, GroupingControl, INTERVAL_NAMES, isoDay, None, Ranking,
  statsStyles, type Grouping,
} from '@/components/stats-charts';
import { colors } from '@/constants/colors';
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

/** The periods offered. */
const PERIODS: { id: PeriodId; label: string; name: string; start: (now: Date) => Date }[] = [
  { id: 'month', label: 'Ce mois-ci', name: 'Ce mois-ci', start: now => new Date(now.getFullYear(), now.getMonth(), 1) },
  { id: 'quarter', label: '3 mois', name: '3 derniers mois', start: now => new Date(now.getFullYear(), now.getMonth() - 2, 1) },
  { id: 'year', label: '12 mois', name: '12 derniers mois', start: now => new Date(now.getFullYear(), now.getMonth() - 11, 1) },
];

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
      contentContainerStyle={statsStyles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}>
      <Chips options={PERIODS} value={period} onChange={setPeriod} />
      <GroupingControl value={grouping} interval={interval} onChange={setGrouping} />

      {error && <EmptyState title="Erreur" message={error} />}
      {!stats && !error && <ActivityIndicator style={statsStyles.loading} />}

      {stats && (
        <>
          <Figures>
            <Figure label="Écoutes" value={String(stats.volume)} />
            <Figure label="Temps d’écoute" value={formatSpan(stats.totalDuration)} />
            <Figure label="Durée moyenne" value={stats.volume ? formatSpan(stats.totalDuration / stats.volume) : '—'} />
            <Figure label="Bénévolat (permanences)" value={formatSpan(stats.totalVolunteerSeconds)} />
          </Figures>

          <Section title={`Écoutes par ${INTERVAL_NAMES[interval]}`}>
            <BarChart points={stats.timeSeries.map(p => ({ date: p.date, value: p.volume }))} interval={interval} unit="écoutes" />
          </Section>

          <Columns>
            <Column>
              <Section title="Catégories">
                <Ranking rows={categories.map(([label, count]) => ({ label, count }))} empty="Aucune catégorie sur la période." />
              </Section>
            </Column>
            <Column>
              {feedback.length === 0 ? (
                <Section title="Retours des personnes">
                  <None>Aucun questionnaire rempli sur la période.</None>
                </Section>
              ) : feedback.map(([title, values]) => (
                <Section key={title} title={title}>
                  <Ranking rows={values.map(([label, count]) => ({ label, count }))} />
                </Section>
              ))}
            </Column>
          </Columns>
        </>
      )}
    </ScrollView>
  );
}
