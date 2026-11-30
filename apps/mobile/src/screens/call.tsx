import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActionSheetIOS, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, SOLAR_GREEN } from '@/constants/colors';
import { formatDuration, initials } from '@/lib/format';
import { useCall } from '@/lib/voice/call';
import type { VoiceParticipant } from '@/lib/voice/session';

type Icon = { ios: string; android: string };

/** A large round control with its label below, like the system's own call screen. */
function Control({ icon, label, onPress, active = false, danger = false }: {
  icon: Icon;
  label: string;
  onPress: () => void;
  active?: boolean;
  danger?: boolean;
}) {
  return (
    <View style={styles.controlCell}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: active }}
        style={({ pressed }) => [
          styles.control,
          active && styles.controlActive,
          danger && styles.controlDanger,
          pressed && { opacity: 0.75 },
        ]}>
        <SymbolView name={icon as never} size={26} tintColor={danger ? '#ffffff' : active ? '#000000' : colors.label} />
      </Pressable>
      <Text style={styles.controlLabel} numberOfLines={1}>{label}</Text>
    </View>
  );
}

/** A participant: their initials in a circle, ringed in green while they speak. */
function Participant({ p, label }: { p: VoiceParticipant; label: string }) {
  return (
    <View
      style={styles.participant}
      accessible
      accessibilityLabel={`${label}${p.muted ? ', micro coupé' : ''}${p.speaking ? ', parle' : ''}`}>
      <View style={[styles.avatar, p.speaking && styles.avatarSpeaking]}>
        <Text style={styles.avatarText}>{p.self ? 'Vous' : initials(label)}</Text>
        {p.muted && (
          <View style={styles.mutedBadge}>
            <SymbolView name={{ ios: 'mic.slash.fill', android: 'mic_off' }} size={12} tintColor="#ffffff" />
          </View>
        )}
      </View>
      <Text style={styles.participantName} numberOfLines={1}>{label}</Text>
    </View>
  );
}

/**
 * The call, full screen, like Discord's voice panel: who is there and who speaks, and every
 * control. A swipe down (or the chevron) keeps the call going and gives the app back; the bar
 * above the tab bar, or in the conversation, brings this screen back.
 */
export function CallScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { call, hangUp, setMuted, setSpeaker, audioRoutes, setAudioRoute } = useCall();
  const [now, setNow] = useState(() => Date.now());

  // The timer
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // The call ended (hung up, the other side, a failure): the screen goes away
  useEffect(() => {
    if (!call && router.canGoBack()) router.back();
  }, [call, router]);

  if (!call) return <View style={styles.screen} />;

  const ticket = call.room.type === 'ticket';
  const others = call.participants.filter(p => !p.self);
  const me = call.participants.find(p => p.self);
  const status = call.status === 'connecting'
    ? 'Connexion…'
    : call.status === 'reconnecting'
      ? 'Reconnexion…'
      : ticket && others.length === 0
        ? 'En attente de la personne'
        : call.connectedAt ? formatDuration(now - call.connectedAt) : 'En appel';

  const openConversation = () => {
    router.back();
    if (ticket) router.navigate({ pathname: '/ecoute/[channelId]', params: { channelId: call.room.channelId } });
    else router.navigate('/permanence-chat');
  };

  // The outputs iOS offers: the iPhone, the loudspeaker, AirPods, a car…
  const chooseOutput = async () => {
    const routes = await audioRoutes();
    if (Platform.OS !== 'ios' || routes.length === 0) return setSpeaker(!call.speaker);
    const names = routes.map(r => `${r.selected ? '✓ ' : ''}${r.name}`);
    ActionSheetIOS.showActionSheetWithOptions(
      { title: 'Sortie audio', options: [...names, 'Annuler'], cancelButtonIndex: names.length },
      index => {
        if (index < routes.length) setAudioRoute(routes[index].name);
      },
    );
  };

  return (
    // A sheet: it starts below the status bar already
    <View style={[styles.screen, { paddingTop: 20, paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.top}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Réduire l'appel" hitSlop={12}>
          <SymbolView name={{ ios: 'chevron.down', android: 'expand_more' }} size={24} tintColor={colors.label} />
        </Pressable>
        <View style={styles.heading} accessible accessibilityRole="header">
          <Text style={styles.title} numberOfLines={1}>{call.title}</Text>
          <Text style={styles.status}>{status}</Text>
        </View>
        <Pressable onPress={openConversation} accessibilityRole="button" accessibilityLabel="Ouvrir la conversation" hitSlop={12}>
          <SymbolView name={{ ios: 'bubble.left.and.bubble.right', android: 'forum' }} size={22} tintColor={colors.label} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.grid}>
        {me && <Participant p={me} label="Vous" />}
        {others.map(p => (
          <Participant key={p.peerId} p={p} label={ticket ? 'La personne' : p.name} />
        ))}
        {ticket && others.length === 0 && (
          <Text style={styles.hint}>La personne peut vous rejoindre depuis sa fenêtre de discussion, ou le lien reçu sur Discord.</Text>
        )}
      </ScrollView>

      <View style={styles.controls}>
        <Control
          icon={call.muted ? { ios: 'mic.slash.fill', android: 'mic_off' } : { ios: 'mic.fill', android: 'mic' }}
          label={call.muted ? 'Micro coupé' : 'Micro'}
          onPress={() => setMuted(!call.muted)}
          active={call.muted}
        />
        <Control
          icon={{ ios: 'speaker.wave.3.fill', android: 'volume_up' }}
          label="Haut-parleur"
          onPress={() => setSpeaker(!call.speaker)}
          active={call.speaker}
        />
        <Control icon={{ ios: 'airplayaudio', android: 'headphones' }} label="Sortie" onPress={() => void chooseOutput()} />
        <Control icon={{ ios: 'phone.down.fill', android: 'call_end' }} label="Raccrocher" onPress={hangUp} danger />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 20,
  },
  heading: {
    flex: 1,
    alignItems: 'center',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.label,
  },
  status: {
    marginTop: 2,
    fontSize: 15,
    color: colors.secondaryLabel,
    fontVariant: ['tabular-nums'],
  },
  grid: {
    flexGrow: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignContent: 'center',
    gap: 24,
    padding: 24,
  },
  participant: {
    width: 96,
    alignItems: 'center',
    gap: 8,
  },
  avatar: {
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
    borderWidth: 3,
    borderColor: 'transparent',
  },
  avatarSpeaking: {
    borderColor: SOLAR_GREEN,
  },
  avatarText: {
    fontSize: 24,
    fontWeight: '600',
    color: colors.label,
  },
  mutedBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.danger,
    borderWidth: 2,
    borderColor: colors.background,
  },
  participantName: {
    fontSize: 14,
    color: colors.label,
  },
  hint: {
    width: '100%',
    textAlign: 'center',
    fontSize: 15,
    lineHeight: 21,
    color: colors.secondaryLabel,
    paddingHorizontal: 16,
  },
  controls: {
    flexDirection: 'row',
    justifyContent: 'space-evenly',
    paddingHorizontal: 12,
  },
  controlCell: {
    alignItems: 'center',
    gap: 8,
    width: 80,
  },
  control: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
  },
  controlActive: {
    backgroundColor: '#ffffff',
  },
  controlDanger: {
    backgroundColor: colors.danger,
  },
  controlLabel: {
    fontSize: 13,
    color: colors.label,
  },
});
