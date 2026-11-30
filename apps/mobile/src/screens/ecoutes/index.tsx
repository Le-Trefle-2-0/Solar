import { useRouter } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { EmptyState, Row, Section } from '@/components/grouped';
import { colors } from '@/constants/colors';
import { useEcoutes } from '@/lib/ecoutes';
import { ecouteTitle, formatAgo } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { Ticket } from '@/lib/types';
import { PresenceCard } from '@/screens/ecoutes/presence-card';
import { SpectateCard } from '@/screens/ecoutes/spectate-card';

const sourceLabel = (t: Ticket) => (t.source === 'discord' ? 'Discord' : 'Site');

export function Ecoutes() {
  const router = useRouter();
  const { can } = useSession();
  const { mine, waiting, others, reports, unread, loading, error, refresh } = useEcoutes();
  const [refreshing, setRefreshing] = useState(false);
  const mayAssign = can('tickets.attribute');

  const open = (t: Ticket) => t.channelId && router.push({ pathname: '/ecoute/[channelId]', params: { channelId: t.channelId } });

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: colors.background }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}>
      <PresenceCard />
      <SpectateCard />

      {error && <EmptyState title="Erreur" message={error} />}

      <Section title="Mes écoutes">
        {mine.length === 0 ? (
          <Row title={loading ? 'Chargement…' : 'Aucune écoute en cours'} subtitle={loading ? undefined : 'Les écoutes qui vous sont attribuées apparaîtront ici.'} />
        ) : mine.map(t => (
          <Row
            key={t.id}
            title={ecouteTitle(t.id)}
            subtitle={`${unread.has(t.channelId ?? '') ? 'Nouveau message · ' : ''}${sourceLabel(t)}${t.voice ? ' · appel vocal' : ''}`}
            detail={formatAgo(t.updatedAt)}
            accessory={unread.has(t.channelId ?? '') ? <View style={styles.unread} accessibilityLabel="Non lu" /> : undefined}
            icon={{ ios: t.voice ? 'phone.fill' : 'bubble.left.and.bubble.right.fill', android: t.voice ? 'call' : 'forum', color: colors.success }}
            onPress={() => open(t)}
          />
        ))}
      </Section>

      {(mayAssign || waiting.length > 0) && (
        <Section title="En attente" footer={mayAssign ? 'Ouvrez une écoute pour l\'attribuer à un·e bénévole présent·e.' : undefined}>
          {waiting.length === 0 ? (
            <Row title="Aucune écoute en attente" />
          ) : waiting.map(t => (
            <Row
              key={t.id}
              title={ecouteTitle(t.id)}
              subtitle={`${sourceLabel(t)} · en attente d'attribution`}
              detail={formatAgo(t.createdAt)}
              icon={{ ios: 'hourglass', android: 'hourglass_top', color: colors.danger }}
              onPress={() => open(t)}
            />
          ))}
        </Section>
      )}

      {others.length > 0 && (
        <Section title="En cours avec d'autres bénévoles">
          {others.map(t => (
            <Row
              key={t.id}
              title={ecouteTitle(t.id)}
              subtitle={sourceLabel(t)}
              detail={formatAgo(t.updatedAt)}
              icon={{ ios: 'person.2', android: 'group' }}
              onPress={() => open(t)}
            />
          ))}
        </Section>
      )}

      {reports.length > 0 && (
        <Section title="Transmissions à rédiger">
          {reports.map(t => (
            <Row
              key={t.id}
              title={ecouteTitle(t.id)}
              subtitle="Écoute terminée"
              icon={{ ios: 'square.and.pencil', android: 'edit_note' }}
              onPress={() => t.channelId && router.push({ pathname: '/transmission/[channelId]', params: { channelId: t.channelId } })}
              accessibilityHint="Ouvre la fiche de transmission"
            />
          ))}
        </Section>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  unread: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.success,
  },
});
