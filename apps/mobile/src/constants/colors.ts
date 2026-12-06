import { Color } from 'expo-router';
import { DynamicColorIOS, Platform } from 'react-native';

/**
 * System colours, so screens follow light/dark mode and the platform's own palette: iOS semantic
 * colours, Android Material 3 dynamic colours.
 */
export const colors = {
  label: Platform.select({ ios: Color.ios.label, default: Color.android.dynamic.onSurface }),
  secondaryLabel: Platform.select({ ios: Color.ios.secondaryLabel, default: Color.android.dynamic.onSurfaceVariant }),
  tertiaryLabel: Platform.select({ ios: Color.ios.tertiaryLabel, default: Color.android.dynamic.outline }),
  background: Platform.select({ ios: Color.ios.systemGroupedBackground, default: Color.android.dynamic.surface }),
  /** Cards and grouped rows, on `background`. */
  card: Platform.select({ ios: Color.ios.secondarySystemGroupedBackground, default: Color.android.dynamic.surfaceContainer }),
  separator: Platform.select({ ios: Color.ios.separator, default: Color.android.dynamic.outlineVariant }),
  danger: Platform.select({ ios: Color.ios.systemRed, default: Color.android.dynamic.error }),
  success: Platform.select({ ios: Color.ios.systemGreen, default: Color.android.dynamic.primary }),
  warning: Platform.select({ ios: Color.ios.systemOrange, default: Color.android.dynamic.tertiary }),
  /** Text and icons on Solar's green. */
  onAccent: '#1b2a1a',
};

/** Solar's green (apps/web/app/globals.css). */
export const SOLAR_GREEN = '#8cc088';
/** A darker green, readable as text on light backgrounds. */
export const SOLAR_GREEN_TEXT = '#3b7037';

/**
 * Solar's green as the app's accent on iOS (tab bar, back buttons, header buttons) instead of the
 * system blue: the darker one in light mode, readable on white (5.9:1), the bright one in dark
 * mode (10:1 on black). Android keeps Material You's colours, taken from the wallpaper.
 */
export const SOLAR_TINT = { light: SOLAR_GREEN_TEXT, dark: SOLAR_GREEN } as const;
export const solarTint = Platform.OS === 'ios' ? DynamicColorIOS(SOLAR_TINT) : undefined;
