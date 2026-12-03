import { useRouter } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { EmptyState, Row, Section } from '@/components/grouped';
import { ReinforcementButton } from '@/components/reinforcement-button';
import { colors, SOLAR_GREEN } from '@/constants/colors';
import { api } from '@/lib/api';
import { useEcoutes } from '@/lib/ecoutes';
import { ecouteTitle, formatRange, formatSpan } from '@/lib/format';
import { useKeyCommand } from '@/lib/key-commands';
import { readable } from '@/lib/layout';
import { useSession } from '@/lib/session';

/** How often the waiting times move on screen. */
const TICK_MS = 15_000;

/** Today's figures (GET /v1/admin/stats), for those who may see the statistics. */
type Today = { volume: number; totalDuration: number };

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

async function fetchToday(): Promise<Today | null> {
  try {
    const res = await api<Today>(`/v1/admin/stats?start=${isoDay(new Date())}&end=${encodeURIComponent(new Date().toISOString())}&interval=day`);
    return { volume: res.volume, totalDuration: res.totalDuration };
  } catch {
    return null;
  }
}

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** A large figure with its label, as on the Statistiques screen. */
function Figure({ value, label, tone }: { value: string; label: string; tone?: 'alert' | 'good' }) {
  return (
    <View style={styles.figure}>
      <Text style={[styles.figureValue, tone === 'alert' && { color: colors.danger }, tone === 'good' && { color: SOLAR_GREEN }]}>{value}</Text>
      <Text style={styles.figureLabel}>{label}</Text>
    </View>
  );
}

/**
 * The permanence in progress, live, for those who assign écoutes: who waits and for how long, who
 * is free, who is listening to whom, who is expected but not there. Everything comes from what
 * the app already follows in real time; today's figures come from the statistics when allowed.
 */
export function Dashboard() {
  const router = useRouter();
  const { can } = useSession();
  const { presence, waiting, others, mine, refresh } = useEcoutes();
  const now = useNow();
  const { width } = useWindowDimensions();
  const [refreshing, setRefreshing] = useState(false);
  const [today, setToday] = useState<Today | null>(null);
  const mayStats = can('management.view_stats');

  useEffect(() => {
    if (!mayStats) return;
    let active = true;
    void fetchToday().then(t => {
      if (active) setToday(t);
    });
    return () => {
      active = false;
    };
  }, [mayStats]);

  const onRefresh = async () => {
    setRefreshing(true);
    const [, t] = await Promise.all([refresh(), mayStats ? fetchToday() : Promise.resolve(null)]);
    setToday(t);
    setRefreshing(false);
  };
  useKeyCommand('refresh', () => void onRefresh());

  const permanence = presence?.permanence ?? null;
  const team = presence?.team ?? null;
  const available = team?.present.filter(p => p.status === 'available') ?? [];
  const listening = team?.present.filter(p => p.status === 'in_ticket') ?? [];
  const waits = waiting.map(t => now - new Date(t.createdAt).getTime());
  const longest = waits.length ? Math.max(...waits) : 0;
  const average = waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : 0;
  const inProgress = mine.length + others.length;
  // Side by side when there is room: two rows of figures on a phone; on a large screen (iPad in
  // landscape, a computer) the queue on the left and the team on the right
  const columns = width >= 600 ? 4 : 2;
  const twoColumns = width >= 1000;

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[styles.content, twoColumns ? styles.wide : readable]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}>
      <Stack.Screen options={{ title: 'Suivi de permanence' }} />

      {!permanence ? (
        <EmptyState title="Aucune permanence en cours" message="Le tableau de bord se remplit pendant les permanences." />
      ) : (
        <>
          <Text style={styles.eyebrow}>{`${permanence.title} · ${formatRange(permanence.start, permanence.end)}`}</Text>
          <View style={styles.figures}>
            {[
              <Figure key="w" value={String(waiting.length)} label="en attente" tone={waiting.length ? 'alert' : undefined} />,
              <Figure key="l" value={waits.length ? formatSpan(longest / 1000) : '—'} label="attente la plus longue" tone={longest > 10 * 60_000 ? 'alert' : undefined} />,
              <Figure key="a" value={String(available.length)} label={available.length > 1 ? 'disponibles' : 'disponible'} tone={available.length ? 'good' : undefined} />,
              <Figure key="e" value={String(inProgress)} label="écoutes en cours" />,
            ].map((f, i) => (
              <View key={i} style={{ width: `${100 / columns}%` }}>{f}</View>
            ))}
          </View>
          {waits.length > 1 && <Text style={styles.note}>{`Attente moyenne : ${formatSpan(average / 1000)}`}</Text>}
          {can('tickets.attribute') && (
            <View style={styles.reinforce}>
              <ReinforcementButton waiting={waiting.length} available={available.length} />
            </View>
          )}
        </>
      )}

      <View style={twoColumns ? styles.columns : undefined}>
        <View style={twoColumns ? styles.column : undefined}>
      {waiting.length > 0 && (
        <Section title="En attente" footer={can('tickets.attribute') ? 'Touchez une écoute pour l’attribuer.' : undefined}>
          {waiting.map((t, i) => (
            <Row
              key={t.id}
              title={ecouteTitle(t.id)}
              subtitle={t.source === 'discord' ? 'Discord' : 'Site'}
              detail={formatSpan(waits[i] / 1000)}
              icon={{ ios: 'hourglass', android: 'hourglass_top', color: colors.danger }}
              onPress={t.channelId && can('tickets.attribute') ? () => router.push({ pathname: '/attribuer/[channelId]', params: { channelId: t.channelId! } }) : undefined}
            />
          ))}
        </Section>
      )}
      {today && (
        <Section title="Aujourd’hui">
          <Row title="Écoutes" detail={String(today.volume)} />
          <Row title="Durée totale" detail={formatSpan(today.totalDuration)} />
        </Section>
      )}
        </View>
        <View style={twoColumns ? styles.column : undefined}>
      {team && (
        <>
          <Section title={`Disponibles (${available.length})`}>
            {available.length === 0
              ? <Row title="Personne n’est disponible" subtitle={team.present.length ? 'Toute l’équipe présente est en écoute.' : 'Personne n’a encore rejoint la permanence.'} />
              : available.map(p => <Row key={p.id} title={p.name} icon={{ ios: 'person.fill.checkmark', android: 'how_to_reg', color: SOLAR_GREEN }} />)}
          </Section>
          {listening.length > 0 && (
            <Section title={`En écoute (${listening.length})`}>
              {listening.map(p => (
                <Row
                  key={p.id}
                  title={p.name}
                  detail={p.ticket ? `n°${p.ticket.reference}` : undefined}
                  icon={{ ios: 'ear', android: 'hearing' }}
                  onPress={p.ticket ? () => router.push({ pathname: '/ecoute/[channelId]', params: { channelId: p.ticket!.channelId } }) : undefined}
                />
              ))}
            </Section>
          )}
          {team.expected.length > 0 && (
            <Section title={`Attendus (${team.expected.length})`} footer="Inscrits à la permanence, pas encore arrivés.">
              {team.expected.map(p => <Row key={p.id} title={p.name} icon={{ ios: 'clock', android: 'schedule' }} />)}
            </Section>
          )}
        </>
      )}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingBottom: 32,
  },
  wide: {
    width: '100%',
    maxWidth: 1200,
    alignSelf: 'center',
  },
  columns: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  column: {
    flex: 1,
    minWidth: 0,
  },
  eyebrow: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.secondaryLabel,
    textTransform: 'uppercase',
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  figures: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  figure: {
    margin: 4,
    padding: 14,
    borderRadius: 14,
    backgroundColor: colors.card,
  },
  figureValue: {
    fontSize: 28,
    fontWeight: '700',
    color: colors.label,
    fontVariant: ['tabular-nums'],
  },
  figureLabel: {
    fontSize: 13,
    color: colors.secondaryLabel,
    marginTop: 2,
  },
  reinforce: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 8,
  },
  note: {
    fontSize: 13,
    color: colors.secondaryLabel,
    paddingHorizontal: 20,
    paddingTop: 6,
  },
});
