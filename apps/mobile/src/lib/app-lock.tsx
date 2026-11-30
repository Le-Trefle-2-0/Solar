import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { SymbolView } from 'expo-symbols';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, SOLAR_GREEN } from '@/constants/colors';

/**
 * Locking Solar with Face ID (or the phone's code): écoutes are confidential, and a phone is lent
 * or left unlocked more easily than a computer. On by default where the phone has a code; set per
 * phone. Back after more than GRACE_MS away, the app asks again. In the app switcher, the screen
 * is covered so no écoute shows in its preview.
 */

const KEY = 'solar.appLock';
/** A quick look at another app does not lock. */
const GRACE_MS = 60 * 1000;

interface AppLockValue {
  /** Whether the phone can lock the app (a code or Face ID is set up) */
  available: boolean;
  enabled: boolean;
  /** Turning it off asks Face ID first: someone holding the unlocked phone cannot just switch it off */
  setEnabled: (on: boolean) => Promise<void>;
  /** "Face ID", "Touch ID" or "le code" */
  method: string;
}

const AppLockContext = createContext<AppLockValue>({ available: false, enabled: false, setEnabled: async () => undefined, method: 'Face ID' });

async function authenticate(prompt: string) {
  const res = await LocalAuthentication.authenticateAsync({ promptMessage: prompt, cancelLabel: 'Annuler', disableDeviceFallback: false });
  return res.success;
}

export function AppLockProvider({ children }: { children: ReactNode }) {
  const [available, setAvailable] = useState(false);
  const [enabled, setEnabledState] = useState(false);
  const [method, setMethod] = useState('Face ID');
  // Locked from the start when on: the app may have been opened by someone else
  const [locked, setLocked] = useState(true);
  const [covered, setCovered] = useState(false);
  const [ready, setReady] = useState(false);
  const leftAt = useRef<number | null>(null);
  const prompting = useRef(false);

  // Is a lock possible, and is it on (on by default)?
  useEffect(() => {
    void (async () => {
      const [level, types, stored] = await Promise.all([
        LocalAuthentication.getEnrolledLevelAsync().catch(() => LocalAuthentication.SecurityLevel.NONE),
        LocalAuthentication.supportedAuthenticationTypesAsync().catch((): LocalAuthentication.AuthenticationType[] => []),
        SecureStore.getItemAsync(KEY).catch(() => null),
      ]);
      const can = level !== LocalAuthentication.SecurityLevel.NONE;
      const biometric = level === LocalAuthentication.SecurityLevel.BIOMETRIC_STRONG || level === LocalAuthentication.SecurityLevel.BIOMETRIC_WEAK;
      setMethod(!biometric ? 'le code' : types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION) ? 'Face ID' : 'Touch ID');
      setAvailable(can);
      const on = can && stored !== 'off';
      setEnabledState(on);
      setLocked(on);
      setReady(true);
    })();
  }, []);

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    try {
      if (await authenticate('Déverrouiller Solar')) setLocked(false);
    } finally {
      prompting.current = false;
    }
  }, []);

  // Asked as soon as the lock shows
  useEffect(() => {
    if (ready && enabled && locked && AppState.currentState === 'active') void unlock();
  }, [ready, enabled, locked, unlock]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      // The Face ID prompt itself makes the app "inactive": not a departure
      if (prompting.current) return;
      if (state === 'active') {
        setCovered(false);
        const away = leftAt.current;
        leftAt.current = null;
        if (enabled && away !== null && Date.now() - away > GRACE_MS) setLocked(true);
      } else {
        // The app switcher's preview shows no écoute
        setCovered(true);
        if (state === 'background' && leftAt.current === null) leftAt.current = Date.now();
      }
    });
    return () => sub.remove();
  }, [enabled]);

  const setEnabled = useCallback(async (on: boolean) => {
    if (!on && !(await authenticate('Désactiver le verrouillage de Solar'))) return;
    await SecureStore.setItemAsync(KEY, on ? 'on' : 'off').catch(() => undefined);
    setEnabledState(on);
  }, []);

  const value = useMemo(() => ({ available, enabled, setEnabled, method }), [available, enabled, setEnabled, method]);
  const showLock = !ready || (enabled && locked);

  return (
    <AppLockContext.Provider value={value}>
      {children}
      {/* A modal: it also covers the sheets above the app (call, transmission…) */}
      <Modal visible={showLock || covered} animationType="none" presentationStyle="fullScreen" onRequestClose={() => undefined}>
        <View style={styles.cover} accessibilityViewIsModal>
          <Image source={require('../../assets/images/icon.png')} style={styles.icon} accessibilityIgnoresInvertColors />
          {showLock && ready && (
            <>
              <Text style={styles.title}>Solar est verrouillé</Text>
              <Pressable onPress={() => void unlock()} accessibilityRole="button" style={({ pressed }) => [styles.button, pressed && { opacity: 0.8 }]}>
                <SymbolView name={{ ios: method === 'Face ID' ? 'faceid' : method === 'Touch ID' ? 'touchid' : 'lock.open', android: 'fingerprint' }} size={22} tintColor={colors.onAccent} />
                <Text style={styles.buttonText}>Déverrouiller</Text>
              </Pressable>
            </>
          )}
        </View>
      </Modal>
    </AppLockContext.Provider>
  );
}

export const useAppLock = () => useContext(AppLockContext);

const styles = StyleSheet.create({
  cover: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
    backgroundColor: colors.background,
  },
  icon: {
    width: 96,
    height: 96,
    borderRadius: 22,
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    color: colors.label,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: SOLAR_GREEN,
  },
  buttonText: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.onAccent,
  },
});
