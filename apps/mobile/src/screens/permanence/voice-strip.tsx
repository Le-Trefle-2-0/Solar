import { useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CallBar } from '@/components/call-bar';
import { colors, SOLAR_GREEN } from '@/constants/colors';
import { api } from '@/lib/api';
import { useCall } from '@/lib/voice/call';

/** GET /v1/voice/status, the permanence rooms only. */
interface VoiceStatusResponse {
  available: boolean;
  rooms: { type: string; channelId: string; participants?: { peerId: string; name: string; muted: boolean }[] }[];
}

const STATUS_EVERY_MS = 15_000;

/**
 * The permanence's voice room, above its conversation: who is in it, and a button to join. Once in,
 * the call bar (mute, hang up); the call also shows in iOS's call interface.
 */
export function PermanenceVoice({ channelId, title }: { channelId: string; title: string }) {
  const router = useRouter();
  const voice = useCall();
  const room = { type: 'permanence' as const, channelId };
  const inCall = voice.isIn(room);
  const [names, setNames] = useState<string[] | null>(null);
  const [available, setAvailable] = useState(true);

  // Who is in the room, while the tab is shown
  useFocusEffect(useCallback(() => {
    let active = true;
    const load = () => api<VoiceStatusResponse>('/v1/voice/status')
      .then(res => {
        if (!active) return;
        setAvailable(res.available);
        const r = res.rooms.find(x => x.type === 'permanence' && x.channelId === channelId);
        setNames(r?.participants?.map(p => p.name) ?? []);
      })
      .catch(() => undefined);
    void load();
    const timer = setInterval(load, STATUS_EVERY_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [channelId]));

  if (inCall && voice.call) return <CallBar call={voice.call} onMute={voice.setMuted} onHangUp={voice.hangUp} onOpen={() => router.push('/appel')} />;
  if (!available) return null;

  const count = names?.length ?? 0;
  return (
    <Pressable
      onPress={async () => {
        if (await voice.start(room, title)) router.push('/appel');
      }}
      accessibilityRole="button"
      accessibilityLabel={`Rejoindre le vocal de la permanence${count ? `, ${count} connecté${count > 1 ? 's' : ''}` : ''}`}
      style={({ pressed }) => [styles.strip, pressed && { opacity: 0.7 }]}>
      <SymbolView name={{ ios: 'waveform', android: 'graphic_eq' }} size={18} tintColor={SOLAR_GREEN} />
      <View style={styles.text}>
        <Text style={styles.title}>Vocal de la permanence</Text>
        <Text style={styles.line} numberOfLines={1}>
          {count === 0 ? 'Personne pour le moment' : names!.join(', ')}
        </Text>
      </View>
      <View style={styles.join}>
        <Text style={styles.joinText}>Rejoindre</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 12,
    marginTop: 8,
    marginBottom: 4,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderCurve: 'continuous',
    backgroundColor: colors.card,
  },
  text: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.label,
  },
  line: {
    fontSize: 13,
    color: colors.secondaryLabel,
  },
  join: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: SOLAR_GREEN,
  },
  joinText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.onAccent,
  },
});
