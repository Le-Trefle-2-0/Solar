import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { colors, SOLAR_GREEN } from '@/constants/colors';

/** The main action of a screen, in Solar's green; in red when it refuses or removes something. */
export function PrimaryButton({ title, onPress, loading = false, disabled = false, destructive = false }: {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  destructive?: boolean;
}) {
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [styles.button, destructive && { backgroundColor: colors.danger }, { opacity: inactive ? 0.5 : pressed ? 0.8 : 1 }]}>
      {loading ? <ActivityIndicator color={destructive ? 'white' : colors.onAccent} /> : <Text style={[styles.title, destructive && { color: 'white' }]}>{title}</Text>}
    </Pressable>
  );
}

/** A secondary action, as a text button. */
export function TextButton({ title, onPress, destructive = false }: { title: string; onPress: () => void; destructive?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
      <Text style={[styles.textButton, destructive && { color: colors.danger }]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 50,
    borderRadius: 12,
    borderCurve: 'continuous',
    backgroundColor: SOLAR_GREEN,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.onAccent,
  },
  textButton: {
    fontSize: 15,
    fontWeight: '500',
    color: colors.secondaryLabel,
    textAlign: 'center',
    paddingVertical: 8,
  },
});
