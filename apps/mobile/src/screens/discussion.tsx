import { useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { Stack } from 'expo-router/stack';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Conversation } from '@/components/conversation';
import { EmptyState, Row, Section } from '@/components/grouped';
import { colors } from '@/constants/colors';
import { formatAgo } from '@/lib/format';
import { useKeyCommand } from '@/lib/key-commands';
import { useListColumn, useWide } from '@/lib/layout';
import { useSharedChannels, type SharedChannel } from '@/lib/shared-channels';

const ICONS: Record<string, { ios: 'text.bubble.fill' | 'person.2.fill'; android: 'chat' | 'group' }> = {
  '1': { ios: 'text.bubble.fill', android: 'chat' },
  benevoles: { ios: 'person.2.fill', android: 'group' },
};

const EMPTY: Record<string, string> = {
  '1': 'Aucun message pour l’instant.',
  benevoles: 'Aucun message pour l’instant. Écrivez le premier !',
};

/** "Léa : on se retrouve…", "Relié à Discord · …" */
function subtitleOf(c: SharedChannel): string {
  const latest = c.latest ? `${c.latest.author ? `${c.latest.author} : ` : ''}${c.latest.preview}` : 'Aucun message';
  return c.bridged ? `Relié à Discord · ${latest}` : latest;
}

/** The unread dot, or the number of mentions of me. */
function UnreadMark({ channel }: { channel: SharedChannel }) {
  if (channel.mentions > 0) {
    return (
      <View style={styles.mentions} accessibilityLabel={`${channel.mentions} mention${channel.mentions > 1 ? 's' : ''} non lue${channel.mentions > 1 ? 's' : ''}`}>
        <Text style={styles.mentionsText}>@{channel.mentions > 99 ? '99+' : channel.mentions}</Text>
      </View>
    );
  }
  return channel.unread ? <View style={styles.unread} accessibilityLabel="Non lu" /> : null;
}

/** One shared conversation, below the navigation bar, writable by every member (as on the website). */
export function SharedConversation({ channelId }: { channelId: string }) {
  const headerHeight = useHeaderHeight();
  const { channels } = useSharedChannels();
  const channel = channels.find(c => c.id === channelId);
  return (
    <View style={[styles.screen, { paddingTop: headerHeight }]}>
      <Stack.Screen
        options={{
          headerTitle: () => (
            <View style={styles.headerTitle} accessible accessibilityRole="header">
              <Text style={styles.headerTitleText} numberOfLines={1}>{channel?.name ?? 'Discussion'}</Text>
              {channel?.bridged && <Text style={styles.headerSubtitle} numberOfLines={1}>Relié à Discord</Text>}
            </View>
          ),
        }}
      />
      <Conversation
        key={channelId}
        channelId={channelId}
        writable
        aboveTabBar
        emptyText={EMPTY[channelId] ?? 'Aucun message pour l’instant.'}
        banner={channel?.bridged ? (
          <Text style={styles.bridgeNote}>Les messages passent aussi sur le salon Discord des bénévoles : seul votre pseudo y apparaît.</Text>
        ) : undefined}
      />
    </View>
  );
}

/**
 * The conversations every member shares, outside the écoutes: Discussion BE libre and Chat
 * bénévoles, like Messages' list (latest message, unread dot, mentions). On a large screen, the
 * list beside the conversation.
 */
export function Discussions() {
  const router = useRouter();
  const { channels, loaded, error, refresh } = useSharedChannels();
  const wide = useWide();
  const listColumn = useListColumn();
  const [selected, setSelected] = useState('1');
  const [refreshing, setRefreshing] = useState(false);

  const open = (id: string) => {
    if (wide) setSelected(id);
    else router.push({ pathname: '/salon/[channelId]', params: { channelId: id } });
  };

  const onRefresh = () => {
    setRefreshing(true);
    refresh();
    setTimeout(() => setRefreshing(false), 600);
  };
  useKeyCommand('refresh', onRefresh);

  const list = (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: colors.background }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      {error && channels.length === 0 ? (
        <EmptyState title="Impossible de charger les discussions" message="Tirez vers le bas pour réessayer." />
      ) : (
        <Section footer="Ouvertes à tous les membres de Solar. Le Chat de la permanence est dans l’onglet Permanence.">
          {!loaded && channels.length === 0 ? (
            <Row title="Chargement…" />
          ) : channels.map(c => (
            <Row
              key={c.id}
              title={c.name}
              subtitle={subtitleOf(c)}
              detail={c.latest && !c.unread && !c.mentions ? formatAgo(c.latest.at) : undefined}
              accessory={c.unread || c.mentions ? <UnreadMark channel={c} /> : undefined}
              icon={{ ...(ICONS[c.id] ?? { ios: 'text.bubble.fill', android: 'chat' }), color: colors.success }}
              onPress={() => open(c.id)}
              selected={wide ? selected === c.id : undefined}
            />
          ))}
        </Section>
      )}
    </ScrollView>
  );

  if (!wide) return list;
  return (
    <View style={styles.split}>
      <View style={[styles.sidebar, listColumn]}>{list}</View>
      <View style={styles.detail}>
        <Conversation key={selected} channelId={selected} writable aboveTabBar emptyText={EMPTY[selected] ?? 'Aucun message pour l’instant.'} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  split: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: colors.background,
  },
  sidebar: {
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: colors.separator,
  },
  detail: {
    flex: 1,
  },
  headerTitle: {
    alignItems: 'center',
    maxWidth: 260,
  },
  headerTitleText: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.label,
  },
  headerSubtitle: {
    fontSize: 12,
    color: colors.secondaryLabel,
  },
  bridgeNote: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.secondaryLabel,
    textAlign: 'center',
    paddingHorizontal: 24,
    paddingVertical: 8,
  },
  unread: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.success,
  },
  mentions: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 7,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.success,
  },
  mentionsText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
  },
});
