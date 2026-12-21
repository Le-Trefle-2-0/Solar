import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet } from 'react-native';

import { EmptyState, Row, Section } from '@/components/grouped';
import { colors } from '@/constants/colors';
import { readable } from '@/lib/layout';
import { web } from '@/lib/web';

/** GET /api/mobile/admin (apps/web/app/api/mobile/admin/route.ts) */
export interface AdminOverview {
  groups: { id: string; label: string }[];
  pages: { id: string; label: string; path: string; group: string }[];
  /** Files waiting for review, for account managers only */
  documentsToReview: number | null;
}

export const fetchAdminOverview = () => web<AdminOverview>('/api/mobile/admin');

/** What each of the website's admin pages is about, as an icon */
const ICONS: Record<string, { ios: string; android: string }> = {
  users: { ios: 'person.2', android: 'group' },
  recruitments: { ios: 'person.badge.plus', android: 'person_add' },
  history: { ios: 'clock.arrow.circlepath', android: 'history' },
  stats: { ios: 'chart.bar', android: 'bar_chart' },
  audience: { ios: 'eye', android: 'visibility' },
  load: { ios: 'gauge.medium', android: 'speed' },
  shop: { ios: 'bag', android: 'shopping_bag' },
  donations: { ios: 'eurosign.circle', android: 'euro' },
  newsletters: { ios: 'envelope', android: 'mail' },
  system: { ios: 'waveform.path.ecg', android: 'monitor_heart' },
  bugs: { ios: 'ladybug', android: 'bug_report' },
};
const SETTINGS_ICON = { ios: 'slider.horizontal.3', android: 'tune' };

/**
 * The administration on the go: the volunteers' files to review, natively, and every other page
 * of the website's administration this member may open (the same permissions as its menu),
 * opened inside the app, signed in.
 */
export function AdminScreen() {
  const router = useRouter();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await fetchAdminOverview());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Solar n’a pas pu répondre.');
    }
  }, []);

  // Read again on coming back (a file reviewed meanwhile)
  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  // The pages the app shows itself; every other one in the web view, as on the website
  const open = (id: string, path: string, title: string) => {
    if (id === 'stats') router.push('/stats');
    else if (id === 'audience') router.push('/audience');
    else router.push({ pathname: '/site', params: { path, title } });
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, readable]}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => {
        setRefreshing(true);
        await load();
        setRefreshing(false);
      }} />}>
      <Stack.Screen options={{ title: 'Administration' }} />
      {!data && !error && <ActivityIndicator style={{ marginTop: 48 }} />}
      {error && !data && <EmptyState title="Administration indisponible" message={error} />}
      {data && data.documentsToReview !== null && (
        <Section title="À traiter" footer="Vérifiez les pièces d’identité et casiers judiciaires envoyés, où que vous soyez.">
          <Row
            title="Dossiers administratifs"
            subtitle={data.documentsToReview === 0 ? 'Aucun dossier en attente' : `${data.documentsToReview} en attente de vérification`}
            icon={{ ios: 'checkmark.shield', android: 'verified_user', color: data.documentsToReview ? colors.warning : undefined }}
            detail={data.documentsToReview ? String(data.documentsToReview) : undefined}
            onPress={() => router.push('/dossiers')}
          />
        </Section>
      )}
      {data?.groups.map(group => {
        const pages = data.pages.filter(p => p.group === group.id);
        if (!pages.length) return null;
        return (
          <Section key={group.id} title={group.label}>
            {pages.map(page => {
              const icon = ICONS[page.id] ?? SETTINGS_ICON;
              return (
                <Row
                  key={page.id}
                  title={page.label}
                  icon={{ ios: icon.ios as never, android: icon.android as never }}
                  onPress={() => open(page.id, page.path, page.label)}
                />
              );
            })}
          </Section>
        );
      })}
      {data && !data.pages.length && data.documentsToReview === null && (
        <EmptyState title="Aucune page d’administration" message="Votre rôle ne donne accès à aucune page d’administration." />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingTop: 8, paddingBottom: 32 },
});
