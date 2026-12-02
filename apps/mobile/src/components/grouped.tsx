import { SymbolView, type AndroidSymbol, type SFSymbol } from 'expo-symbols';
import { Children, Fragment, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type ColorValue } from 'react-native';

import { colors } from '@/constants/colors';

/** A titled group of rows, like the sections of iOS's own lists. */
export function Section({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <View style={styles.section}>
      {title && <Text style={styles.header} accessibilityRole="header">{title}</Text>}
      <View style={styles.group}>
        {rows.map((row, i) => (
          <Fragment key={i}>
            {i > 0 && <View style={styles.separator} />}
            {row}
          </Fragment>
        ))}
      </View>
      {footer && <Text style={styles.footer}>{footer}</Text>}
    </View>
  );
}

export interface RowProps {
  title: string;
  subtitle?: string;
  /** Short text on the right ("il y a 5 min"). */
  detail?: string;
  icon?: { ios: SFSymbol; android: AndroidSymbol; color?: ColorValue | null };
  /** Something on the right instead of `detail` (a badge, a button). */
  accessory?: ReactNode;
  onPress?: () => void;
  /** Shows the disclosure chevron (on by default when the row is pressable). */
  chevron?: boolean;
  accessibilityHint?: string;
  /** The row whose content is shown beside the list (two columns, on iPad). */
  selected?: boolean;
}

export function Row({ title, subtitle, detail, icon, accessory, onPress, chevron = !!onPress, accessibilityHint, selected }: RowProps) {
  const content = (
    <View style={styles.row}>
      {icon && (
        <SymbolView name={{ ios: icon.ios, android: icon.android }} size={22} tintColor={icon.color ?? colors.secondaryLabel ?? undefined} style={styles.icon} />
      )}
      <View style={styles.texts}>
        <Text style={styles.title} numberOfLines={2}>{title}</Text>
        {subtitle && <Text style={styles.subtitle} numberOfLines={2}>{subtitle}</Text>}
      </View>
      {accessory ?? (detail ? <Text style={styles.detail}>{detail}</Text> : null)}
      {chevron && <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right' }} size={13} tintColor={colors.tertiaryLabel} weight="semibold" />}
    </View>
  );
  if (!onPress) return content;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityHint={accessibilityHint}
      accessibilityState={selected === undefined ? undefined : { selected }}
      style={({ pressed }) => (pressed || selected) && styles.pressed}>
      {content}
    </Pressable>
  );
}

/** A short message in place of a list (nothing to show, an error). */
export function EmptyState({ title, message }: { title: string; message?: string }) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{title}</Text>
      {message && <Text style={styles.emptyMessage}>{message}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginHorizontal: 16,
    marginBottom: 24,
  },
  header: {
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
    color: colors.secondaryLabel,
    marginBottom: 6,
    marginLeft: 16,
  },
  group: {
    backgroundColor: colors.card,
    borderRadius: 12,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 16,
    backgroundColor: colors.separator,
  },
  footer: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.secondaryLabel,
    marginTop: 6,
    marginHorizontal: 16,
  },
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  pressed: {
    backgroundColor: colors.separator,
  },
  icon: {
    width: 26,
    height: 26,
  },
  texts: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 17,
    color: colors.label,
  },
  subtitle: {
    fontSize: 14,
    color: colors.secondaryLabel,
  },
  detail: {
    fontSize: 15,
    color: colors.secondaryLabel,
  },
  empty: {
    alignItems: 'center',
    paddingHorizontal: 32,
    paddingVertical: 24,
    gap: 6,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.label,
    textAlign: 'center',
  },
  emptyMessage: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.secondaryLabel,
    textAlign: 'center',
  },
});
