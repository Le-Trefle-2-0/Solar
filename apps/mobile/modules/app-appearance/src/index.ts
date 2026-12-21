import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

type AppAppearanceModule = {
  isSupported(): boolean;
  setNightMode(mode: 'auto' | 'light' | 'dark'): boolean;
};

/** Android only (android/…/AppAppearanceModule.kt); null on iOS and on builds without the module. */
const native = Platform.OS === 'android' ? requireOptionalNativeModule<AppAppearanceModule>('AppAppearance') : null;

/** Whether Android can give Solar its own appearance (Android 12 and later, with the module). */
export function canSetAppNightMode(): boolean {
  return native?.isSupported() ?? false;
}

/** The whole app light, dark or as the phone (Android): false when it cannot. */
export function setAppNightMode(mode: 'auto' | 'light' | 'dark'): boolean {
  return native?.setNightMode(mode) ?? false;
}
