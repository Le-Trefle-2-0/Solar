import { useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Conversation } from '@/components/conversation';
import { EmptyState, Row, Section } from '@/components/grouped';
import { colors } from '@/constants/colors';
import { api, ApiError } from '@/lib/api';
import { ecouteTitle, formatShortDay, formatSpan, formatTime } from '@/lib/format';
import { useListColumn } from '@/lib/layout';
import { useProtectedScreen } from '@/lib/protect-screen';

/** GET /v1/tickets/history: the ended écoutes, newest first. */
interface PastEcoute {
  id: number;
  channelId: string | null;
  createdAt: string;
  updatedAt: string;
  statusName: 'closed' | 'commented';
  source: string;
  voice: boolean;
  categories: string[] | null;
  /** Seconds between its opening and its end. */
  duration: number;
  user: { id: string; name: string; displayUsername: string | null } | null;
}

async function fetchHistory(): Promise<{ tickets: PastEcoute[] } | { error: string }> {
  try {
    const res = await api<{ tickets: PastEcoute[] }>('/v1/tickets/history');
    return { tickets: res.tickets ?? [] };
  } catch (e) {
    return { error: e instanceof ApiError && e.status === 403 ? "Votre rôle ne permet pas de consulter l'historique." : "Impossible de charger l'historique." };
  }
}

const monthLabel = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });

/**
 * Past écoutes, as the website's Historique, for those who may read them: the list on the left,
 * searchable by number or volunteer, and the chosen écoute's conversation, read only, on the right.
 * A large-screen tab (iPad, tablets, Chromebooks).
 */
export function History() {
  const listColumn = useListColumn();
  useProtectedScreen('history');
  const router = useRouter();
  const headerHeight = useHeaderHeight();
  const [tickets, setTickets] = useState<PastEcoute[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<PastEcoute | null>(null);

  const load = useCallback(() => fetchHistory().then(res => {
    if ('error' in res) setError(res.error);
    else {
      setTickets(res.tickets);
      setError(null);
    }
  }), []);

  useEffect(() => {
    let active = true;
    void fetchHistory().then(res => {
      if (!active) return;
      if ('error' in res) setError(res.error);
      else setTickets(res.tickets);
    });
    return () => {
      active = false;
    };
  }, []);

  // By month, after the search: "42" finds the écoute n°42, "mar" the volunteers named Marie, Martin…
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^n°\s*/, '');
    const shown = (tickets ?? []).filter(t => !q
      || String(t.id).startsWith(q)
      || (t.user?.name ?? '').toLowerCase().includes(q)
      || (t.categories ?? []).some(c => c.toLowerCase().includes(q)));
    const byMonth = new Map<string, PastEcoute[]>();
    for (const t of shown) {
      const label = monthLabel.format(new Date(t.createdAt));
      byMonth.set(label, [...(byMonth.get(label) ?? []), t]);
    }
    return [...byMonth.entries()];
  }, [tickets, query]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  return (
    <View style={styles.split}>
      <ScrollView
        style={[styles.sidebar, listColumn]}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}>
        <View style={styles.search}>
          <SymbolView name={{ ios: 'magnifyingglass', android: 'search' }} size={16} tintColor={colors.secondaryLabel} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Numéro, bénévole, catégorie"
            placeholderTextColor={colors.tertiaryLabel}
            style={styles.searchInput}
            clearButtonMode="while-editing"
            autoCorrect={false}
            accessibilityLabel="Rechercher une écoute"
          />
        </View>
        {error && <EmptyState title="Erreur" message={error} />}
        {tickets && groups.length === 0 && <EmptyState title={query ? 'Aucun résultat' : 'Aucune écoute terminée'} />}
        {groups.map(([month, list]) => (
          <Section key={month} title={month}>
            {list.map(t => (
              <Row
                key={t.id}
                title={ecouteTitle(t.id)}
                subtitle={`${t.user?.name ?? 'Sans bénévole'} · ${formatShortDay(t.createdAt)} · ${formatSpan(t.duration)}`}
                icon={{ ios: t.voice ? 'phone' : 'bubble.left.and.bubble.right', android: t.voice ? 'call' : 'forum' }}
                onPress={() => setSelected(t)}
                selected={selected?.id === t.id}
              />
            ))}
          </Section>
        ))}
      </ScrollView>

      <View style={[styles.detail, { paddingTop: headerHeight }]}>
        {selected?.channelId ? (
          <>
            <View style={styles.paneHeader}>
              <View style={styles.paneTitle}>
                <Text style={styles.title} accessibilityRole="header">{ecouteTitle(selected.id)}</Text>
                <Text style={styles.subtitle} numberOfLines={2}>
                  {[
                    selected.user?.name ?? 'Sans bénévole',
                    `${formatShortDay(selected.createdAt)}, ${formatTime(selected.createdAt)} – ${formatTime(selected.updatedAt)}`,
                    formatSpan(selected.duration),
                    selected.source === 'discord' ? 'Discord' : 'Site',
                    selected.statusName === 'commented' ? 'transmission écrite' : 'transmission à écrire',
                  ].join(' · ')}
                </Text>
                {!!selected.categories?.length && (
                  <View style={styles.chips}>
                    {selected.categories.map(c => (
                      <Text key={c} style={styles.chip}>{c}</Text>
                    ))}
                  </View>
                )}
              </View>
              <Pressable
                onPress={() => router.push({ pathname: '/infos/[channelId]', params: { channelId: selected.channelId! } })}
                accessibilityRole="button"
                accessibilityLabel="Informations de l'écoute"
                style={styles.headerButton}>
                <SymbolView name={{ ios: 'info.circle', android: 'info' }} size={22} tintColor={colors.label} />
              </Pressable>
            </View>
            <Conversation key={selected.channelId} channelId={selected.channelId} writable={false} aboveTabBar footer="Écoute terminée : lecture seule." />
          </>
        ) : (
          <View style={styles.placeholder}>
            <Text style={styles.placeholderText}>Choisissez une écoute pour relire l’échange.</Text>
          </View>
        )}
      </View>
    </View>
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
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 16,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: colors.card,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 9,
    fontSize: 16,
    color: colors.label,
  },
  detail: {
    flex: 1,
  },
  paneHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingLeft: 20,
    paddingRight: 8,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.separator,
  },
  paneTitle: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.label,
  },
  subtitle: {
    fontSize: 13,
    color: colors.secondaryLabel,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  chip: {
    fontSize: 12,
    color: colors.label,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: colors.card,
  },
  headerButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  placeholderText: {
    fontSize: 17,
    color: colors.secondaryLabel,
    textAlign: 'center',
  },
});
