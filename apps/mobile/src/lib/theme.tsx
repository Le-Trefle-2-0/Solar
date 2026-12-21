import { usePathname, useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import * as Updates from 'expo-updates';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Appearance, DevSettings, Platform, useColorScheme } from 'react-native';

import { canSetAppNightMode, setAppNightMode } from '../../modules/app-appearance/src';

/**
 * The app's appearance, as on the website: light, dark, or the phone's own (auto). Kept on this
 * device.
 *
 * iOS: Appearance.setColorScheme overrides the whole app's style, and its system colours follow.
 * Android: the app's own night mode (Android 12 and later, modules/app-appearance), kept by the
 * system, so the app starts in it. Android's dynamic colours (constants/colors) are worked out
 * once, when the app's code loads: after a change, the code is loaded again, back on the screen
 * it was on; a change of the phone's own waits until no écoute, conversation or form is open.
 */
export type ThemeChoice = 'auto' | 'light' | 'dark';

export const THEME_LABELS: Record<ThemeChoice, string> = { auto: 'Automatique', light: 'Clair', dark: 'Sombre' };

const KEY = 'solar.theme';
/** Where to go back to once the code is loaded again */
const RETURN_KEY = 'solar.theme.return';

const isChoice = (v: unknown): v is ThemeChoice => v === 'auto' || v === 'light' || v === 'dark';

/** Whether this phone can have an appearance of its own for Solar. */
const SUPPORTED = Platform.OS === 'ios' || canSetAppNightMode();

/** Screens loaded again without losing anything: nothing being typed, no call or conversation. */
const RELOADABLE = new Set([
  '/', '/tableau-de-bord', '/discussion', '/historique', '/planning', '/statistiques',
  '/parametres', '/administration', '/notifications', '/sons', '/stats', '/audience',
]);

function apply(choice: ThemeChoice) {
  if (Platform.OS === 'android') setAppNightMode(choice);
  else Appearance.setColorScheme(choice);
}

async function reloadOn(path: string) {
  if (path !== '/') await SecureStore.setItemAsync(RETURN_KEY, path).catch(() => undefined);
  if (__DEV__) DevSettings.reload();
  else await Updates.reloadAsync();
}

const ThemeContext = createContext<{ choice: ThemeChoice; supported: boolean; setChoice: (choice: ThemeChoice) => void }>({
  choice: 'auto',
  supported: false,
  setChoice: () => undefined,
});

export function ThemeChoiceProvider({ children }: { children: ReactNode }) {
  const [choice, setState] = useState<ThemeChoice>('auto');
  const scheme = useColorScheme();
  const router = useRouter();
  const pathname = usePathname();
  // The scheme the colours were worked out for (Android)
  const loadedScheme = useRef(scheme);
  // A change made here, while the system applies it: where to be after loading again
  const awaiting = useRef<{ returnTo: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  // The phone's own change, until on a screen that can be loaded again
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'android' || scheme === loadedScheme.current) return;
    const change = awaiting.current;
    if (change) {
      clearTimeout(change.timer);
      awaiting.current = null;
      void reloadOn(change.returnTo);
    } else {
      setPending(true);
    }
  }, [scheme]);

  useEffect(() => {
    if (pending && RELOADABLE.has(pathname)) void reloadOn(pathname);
  }, [pending, pathname]);

  const applyChoice = useCallback((next: ThemeChoice, returnTo: string) => {
    if (Platform.OS === 'android') {
      if (awaiting.current) clearTimeout(awaiting.current.timer);
      // Nothing to load again if the colours stay the same (auto, and the phone already so)
      awaiting.current = { returnTo, timer: setTimeout(() => (awaiting.current = null), 3000) };
    }
    apply(next);
  }, []);

  useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(RETURN_KEY).then(path => {
      if (!active || !path) return;
      SecureStore.deleteItemAsync(RETURN_KEY).catch(() => undefined);
      router.navigate(path as never);
    }, () => undefined);
    if (SUPPORTED) {
      // Again at each launch: iOS forgets it, and Android when the app is updated
      SecureStore.getItemAsync(KEY).then(stored => {
        if (!active || !isChoice(stored)) return;
        setState(stored);
        applyChoice(stored, '/');
      }, () => undefined);
    }
    return () => {
      active = false;
    };
  }, [applyChoice, router]);

  const setChoice = useCallback((next: ThemeChoice) => {
    if (!SUPPORTED) return;
    setState(next);
    SecureStore.setItemAsync(KEY, next).catch(() => undefined);
    applyChoice(next, '/parametres');
  }, [applyChoice]);

  const value = useMemo(() => ({ choice, supported: SUPPORTED, setChoice }), [choice, setChoice]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useThemeChoice = () => useContext(ThemeContext);
