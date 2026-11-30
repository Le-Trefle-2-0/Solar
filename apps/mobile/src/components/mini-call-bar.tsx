import { useRouter } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, SOLAR_GREEN } from '@/constants/colors';
import { formatDuration } from '@/lib/format';
import { useCall } from '@/lib/voice/call';

/**
 * The call in progress, in the tab bar's accessory (iOS 26), like Discord's voice bar or Music's
 * mini player: it follows across the tabs, a tap brings the call screen back. Rendered only while
 * a call is in progress.
 */
export function MiniCallBar() {
  const router = useRouter();
  const { call, setMuted, hangUp } = useCall();
  const placement = NativeTabs.BottomAccessory.usePlacement();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (!call) return null;
  const status = call.status === 'connected' && call.connectedAt ? formatDuration(now - call.connectedAt) : 'Connexion…';
  const speaking = call.participants.some(p => !p.self && p.speaking);

  return (
    <Pressable
      onPress={() => router.push('/appel')}
      accessibilityRole="button"
      accessibilityLabel={`Appel en cours : ${call.title}, ${status}. Ouvrir l'appel`}
      style={styles.bar}>
      <SymbolView
        name={{ ios: speaking ? 'waveform' : 'phone.fill', android: speaking ? 'graphic_eq' : 'call' }}
        size={16}
        tintColor={SOLAR_GREEN}
      />
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1}>{call.title}</Text>
        {placement === 'regular' && <Text style={styles.status}>{status}</Text>}
      </View>
      <Pressable
        onPress={() => setMuted(!call.muted)}
        accessibilityRole="button"
        accessibilityLabel={call.muted ? 'Réactiver le micro' : 'Couper le micro'}
        hitSlop={8}>
        <SymbolView
          name={call.muted ? { ios: 'mic.slash.fill', android: 'mic_off' } : { ios: 'mic.fill', android: 'mic' }}
          size={18}
          tintColor={call.muted ? colors.danger : colors.label}
        />
      </Pressable>
      <Pressable onPress={hangUp} accessibilityRole="button" accessibilityLabel="Raccrocher" hitSlop={8}>
        <SymbolView name={{ ios: 'phone.down.fill', android: 'call_end' }} size={18} tintColor={colors.danger} />
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
  },
  text: {
    flex: 1,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.label,
  },
  status: {
    fontSize: 12,
    color: colors.secondaryLabel,
    fontVariant: ['tabular-nums'],
  },
});
