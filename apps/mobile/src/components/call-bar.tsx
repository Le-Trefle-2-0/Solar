import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, SOLAR_GREEN } from '@/constants/colors';
import type { ActiveCall } from '@/lib/voice/call';

const STATUS: Record<string, string> = {
  connecting: 'Connexion…',
  connected: 'En appel',
  reconnecting: 'Reconnexion…',
};

/** A round control, like the system's own call buttons. */
function Control({ icon, label, onPress, tone = 'plain', active = false }: {
  icon: { ios: string; android: string };
  label: string;
  onPress: () => void;
  tone?: 'plain' | 'danger';
  active?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      hitSlop={6}
      style={({ pressed }) => [
        styles.control,
        tone === 'danger' && styles.controlDanger,
        active && styles.controlActive,
        pressed && { opacity: 0.7 },
      ]}>
      <SymbolView
        name={icon as never}
        size={20}
        tintColor={tone === 'danger' || active ? '#ffffff' : colors.label}
      />
    </Pressable>
  );
}

/**
 * The call in progress, above a conversation: who is there (and who speaks), mute and hang up.
 * `summary` replaces the participants line (an écoute: whether the person has joined).
 */
export function CallBar({ call, onMute, onHangUp, onOpen, summary }: {
  call: ActiveCall;
  /** A tap on the bar: the full call screen */
  onOpen?: () => void;
  onMute: (muted: boolean) => void;
  onHangUp: () => void;
  summary?: string;
}) {
  const others = call.participants.filter(p => !p.self);
  const speaking = others.filter(p => p.speaking).map(p => p.name);
  const line = summary
    ?? (others.length === 0
      ? 'Personne d’autre pour le moment'
      : others.map(p => `${p.name}${p.muted ? ' (micro coupé)' : ''}`).join(', '));
  return (
    <View style={styles.bar} accessibilityLiveRegion="polite">
      <Pressable
        style={styles.text}
        onPress={onOpen}
        disabled={!onOpen}
        accessibilityRole="button"
        accessibilityHint="Ouvre l'appel en plein écran">
        <Text style={styles.status}>
          {STATUS[call.status] ?? 'Appel'}
          {speaking.length > 0 && call.status === 'connected' ? ` · ${speaking.join(', ')} parle` : ''}
        </Text>
        <Text style={styles.line} numberOfLines={2}>{line}</Text>
      </Pressable>
      <Control
        icon={call.muted ? { ios: 'mic.slash.fill', android: 'mic_off' } : { ios: 'mic.fill', android: 'mic' }}
        label={call.muted ? 'Réactiver le micro' : 'Couper le micro'}
        onPress={() => onMute(!call.muted)}
        active={call.muted}
      />
      <Control icon={{ ios: 'phone.down.fill', android: 'call_end' }} label="Raccrocher" onPress={onHangUp} tone="danger" />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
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
  status: {
    fontSize: 15,
    fontWeight: '600',
    color: SOLAR_GREEN,
  },
  line: {
    fontSize: 13,
    color: colors.secondaryLabel,
  },
  control: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  controlActive: {
    backgroundColor: colors.secondaryLabel,
  },
  controlDanger: {
    backgroundColor: colors.danger,
  },
});
