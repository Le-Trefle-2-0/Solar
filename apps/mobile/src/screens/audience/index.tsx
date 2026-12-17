import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { EmptyState, Section } from '@/components/grouped';
import {
  autoInterval, BarChart, Chips, Column, Columns, Figure, Figures, groupDays, GroupingControl, INTERVAL_NAMES, Ranking,
  Segments, statsStyles, Variation, type Grouping, type RankingRow,
} from '@/components/stats-charts';
import { colors, SOLAR_GREEN } from '@/constants/colors';
import { ApiError } from '@/lib/api';
import { web } from '@/lib/web';

/** GET /api/mobile/audience (apps/web/app/api/mobile/audience/route.ts): the website's Audience du site. */
interface AudienceResponse {
  from: string;
  to: string;
  totals: { visits: number; imported: number; pageViews: number; pagesPerVisit: number; bounceRate: number; avgVisitSeconds: number | null };
  previous: { visits: number; pageViews: number };
  days: { day: string; visits: number; pageViews: number }[];
  /** Each month's visits this year and the two before (null: no figure) */
  years: { years: number[]; months: { month: number; visits: (number | null)[] }[]; imported: boolean } | null;
  hours: { hour: number; visits: number }[];
  sources: RankingRow[];
  referrers: RankingRow[];
  campaigns: RankingRow[];
  pages: RankingRow[];
  entryPages: RankingRow[];
  journeys: RankingRow[];
  devices: RankingRow[];
  browsers: RankingRow[];
  os: RankingRow[];
  regions: RankingRow[];
  languages: RankingRow[];
}

type Days = 7 | 30 | 90 | 365;
const PERIODS: { id: Days; label: string; name: string }[] = [
  { id: 7, label: '7 j', name: '7 derniers jours' },
  { id: 30, label: '30 j', name: '30 derniers jours' },
  { id: 90, label: '3 mois', name: '3 derniers mois' },
  { id: 365, label: '12 mois', name: '12 derniers mois' },
];

type Tab = 'sources' | 'pages' | 'journeys' | 'tech';
const TABS: { id: Tab; label: string }[] = [
  { id: 'sources', label: 'Provenance' },
  { id: 'pages', label: 'Pages' },
  { id: 'journeys', label: 'Parcours' },
  { id: 'tech', label: 'Appareils' },
];

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
/** Under the twelve months' bars, where the full names do not fit */
const SHORT_MONTHS = ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc'];
/** The two years before in lighter shades, this year in the site's green, as on the website */
const YEAR_COLORS = ['#a1a1aa', '#5b8def', SOLAR_GREEN];

const number = (n: number) => n.toLocaleString('fr-FR');
const percent = (n: number) => `${Math.round(n * 100)} %`;

function duration(seconds: number | null): string {
  if (seconds === null) return '—';
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}`;
}

async function fetchAudience(days: Days): Promise<{ report: AudienceResponse } | { error: string }> {
  try {
    return { report: await web<AudienceResponse>(`/api/mobile/audience?days=${days}`) };
  } catch (e) {
    return { error: e instanceof ApiError && e.status === 403 ? 'Votre rôle ne permet pas de voir l’audience du site.' : 'Impossible de charger l’audience du site.' };
  }
}

/**
 * Administration › Audience du site, natively: the public site's visits (no cookie, no IP address,
 * members signed in not counted), as on the website, without its journeys' flow chart.
 */
export function Audience() {
  const [days, setDays] = useState<Days>(30);
  const [grouping, setGrouping] = useState<Grouping>('auto');
  const [tab, setTab] = useState<Tab>('sources');
  const [loaded, setLoaded] = useState<{ days: Days; report: AudienceResponse } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Grouped here: the website sends the visits day by day
  const now = new Date();
  const interval = grouping === 'auto' ? autoInterval(new Date(now.getTime() - days * 86_400_000), now) : grouping;
  const report = loaded?.days === days ? loaded.report : null;

  const load = useCallback(() => fetchAudience(days).then(res => {
    if ('error' in res) setError(res.error);
    else {
      setLoaded({ days, report: res.report });
      setError(null);
    }
  }), [days]);

  useEffect(() => {
    let active = true;
    void fetchAudience(days).then(res => {
      if (!active) return;
      if ('error' in res) setError(res.error);
      else setLoaded({ days, report: res.report });
    });
    return () => {
      active = false;
    };
  }, [days]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={statsStyles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}>
      <Chips options={PERIODS} value={days} onChange={setDays} />
      <GroupingControl value={grouping} interval={interval} onChange={setGrouping} />

      {error && <EmptyState title="Erreur" message={error} />}
      {!report && !error && <ActivityIndicator style={statsStyles.loading} />}

      {report && (
        <>
          <Figures>
            <Figure label="Visites" value={number(report.totals.visits)}>
              <Variation now={report.totals.visits} before={report.previous.visits} />
            </Figure>
            <Figure label="Pages vues" value={number(report.totals.pageViews)}>
              <Variation now={report.totals.pageViews} before={report.previous.pageViews} />
            </Figure>
            <Figure label="Pages par visite" value={report.totals.pagesPerVisit.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} />
            <Figure label="Visites d’une page" value={percent(report.totals.bounceRate)} />
            <Figure label="Durée moyenne" value={duration(report.totals.avgVisitSeconds)} />
          </Figures>

          <Section
            title={`Visites par ${INTERVAL_NAMES[interval]}`}
            footer={report.totals.imported ? `Dont ${number(report.totals.imported)} comptées par counter.dev, avant notre propre mesure.` : 'À l’heure de Paris. Comparé à la période précédente de même durée.'}>
            <BarChart points={groupDays(report.days.map(d => ({ date: d.day, value: d.visits })), interval)} interval={interval} unit="visites" />
          </Section>

          {report.years && <YearsChart years={report.years} />}

          <View style={styles.tabs}>
            <Segments name="Détail" options={TABS} value={tab} onChange={setTab} />
          </View>
          {tab === 'sources' && (
            <Columns>
              <Column>
                <Section title="D’où viennent les visites" footer="Accès direct : adresse tapée, favori, lien d’une application ou d’un document sans provenance.">
                  <Ranking rows={report.sources} total={report.totals.visits - report.totals.imported} />
                </Section>
              </Column>
              <Column>
                <Section title="Sites qui envoient des visites">
                  <Ranking rows={report.referrers} total={report.totals.visits - report.totals.imported} />
                </Section>
                <Section title="Campagnes" footer="Les liens marqués avec utm_source, utm_medium et utm_campaign, dans une publication ou une affiche.">
                  <Ranking rows={report.campaigns} empty="Aucun lien de campagne sur la période." />
                </Section>
              </Column>
            </Columns>
          )}
          {tab === 'pages' && (
            <Section title="Pages consultées" footer="Vues de chaque page. Entrées : visites qui y commencent ; sorties : visites qui s’y arrêtent.">
              <Ranking rows={report.pages} empty="Aucune page vue sur la période." />
            </Section>
          )}
          {tab === 'journeys' && (
            <Columns>
              <Column>
                <Section title="Premières pages" footer="Où commencent les visites.">
                  <Ranking rows={report.entryPages} total={report.totals.visits - report.totals.imported} />
                </Section>
              </Column>
              <Column>
                <Section title="Parcours les plus fréquents" footer="Les quatre premières pages de chaque visite, dans l’ordre.">
                  <Ranking rows={report.journeys} empty="Aucune visite sur la période." />
                </Section>
              </Column>
            </Columns>
          )}
          {tab === 'tech' && (
            <Columns>
              <Column>
                <Section title="Appareils"><Ranking rows={report.devices} /></Section>
                <Section title="Navigateurs"><Ranking rows={report.browsers} /></Section>
                <Section title="Systèmes"><Ranking rows={report.os} /></Section>
              </Column>
              <Column>
                <Section title="Heures des visites" footer="Début des visites, heure de Paris.">
                  <BarChart points={report.hours.map(h => ({ date: String(h.hour), value: h.visits }))} interval="hour" unit="visites" />
                </Section>
                <Section title="Pays et régions"><Ranking rows={report.regions} /></Section>
                <Section title="Langues du navigateur"><Ranking rows={report.languages} /></Section>
              </Column>
            </Columns>
          )}

          <Text style={statsStyles.note}>
            Les membres connectés à Solar et les robots ne sont pas comptés, ni les visiteurs qui ont refusé la mesure. Sans cookie ni adresse IP.
          </Text>
        </>
      )}
    </ScrollView>
  );
}

/** Each month's visits this year and the two before, side by side. */
function YearsChart({ years }: { years: NonNullable<AudienceResponse['years']> }) {
  const values = years.months.flatMap(m => m.visits.filter((v): v is number => v !== null));
  if (!values.length) return null;
  const max = Math.max(1, ...values);
  return (
    <Section
      title="Visites par mois, sur trois ans"
      footer={`Le mois en cours n’est pas terminé.${years.imported ? ' Avant notre propre mesure, les chiffres viennent de counter.dev (robots compris).' : ''}`}>
      <View style={styles.years}>
        <View style={styles.yearsBars}>
          {years.months.map(m => (
            <View
              key={m.month}
              style={styles.yearsMonth}
              accessible
              accessibilityLabel={`${MONTHS[m.month - 1]} : ${years.years.map((y, i) => `${y}, ${m.visits[i] ?? 'aucun chiffre'}`).join(' ; ')}`}>
              {m.visits.map((v, i) => (
                <View key={i} style={[styles.yearsBar, { height: `${((v ?? 0) / max) * 100}%`, backgroundColor: YEAR_COLORS[i] }]} />
              ))}
            </View>
          ))}
        </View>
        <View style={styles.yearsLabels}>
          {years.months.map(m => <Text key={m.month} style={styles.yearsLabel} numberOfLines={1}>{SHORT_MONTHS[m.month - 1]}</Text>)}
        </View>
        <View style={styles.legend}>
          {years.years.map((y, i) => (
            <View key={y} style={styles.legendItem}>
              <View style={[styles.legendSwatch, { backgroundColor: YEAR_COLORS[i] }]} />
              <Text style={styles.legendText}>{y}</Text>
            </View>
          ))}
        </View>
      </View>
    </Section>
  );
}

const styles = StyleSheet.create({
  tabs: {
    paddingTop: 14,
  },
  years: {
    padding: 16,
    gap: 6,
  },
  yearsBars: {
    height: 160,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
  },
  yearsMonth: {
    flex: 1,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 1,
  },
  yearsBar: {
    flex: 1,
    minHeight: 1,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
  },
  yearsLabels: {
    flexDirection: 'row',
    gap: 4,
  },
  yearsLabel: {
    flex: 1,
    textAlign: 'center',
    fontSize: 10,
    color: colors.secondaryLabel,
  },
  legend: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 16,
    marginTop: 6,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendSwatch: {
    width: 12,
    height: 12,
    borderRadius: 3,
  },
  legendText: {
    fontSize: 13,
    color: colors.secondaryLabel,
  },
});
