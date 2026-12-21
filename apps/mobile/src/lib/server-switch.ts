import * as SecureStore from 'expo-secure-store';
import * as Updates from 'expo-updates';
import { DevSettings } from 'react-native';

import { IS_DEMO, isDemoEmail, SERVER_CHOICE_KEY } from '@/lib/config';

/** The sign-in to finish once the app has started again on the other server (a few seconds) */
const PENDING_KEY = 'solar.pending-sign-in';
const PENDING_FOR_MS = 2 * 60_000;

interface Pending {
  email: string;
  password: string;
  at: number;
}

/**
 * Before signing in: an @demo.letrefle.org account belongs to the review demo, every other one to
 * the production. When the app talks to the other one, it remembers the server, keeps the sign-in
 * in the keychain for a moment, and starts again (the addresses are read at start, lib/config.ts);
 * the sign-in screen then finishes it (takePendingSignIn). Returns true when it starts again.
 */
export async function switchServerFor(email: string, password: string): Promise<boolean> {
  const demo = isDemoEmail(email);
  if (demo === IS_DEMO) return false;
  SecureStore.setItem(SERVER_CHOICE_KEY, demo ? 'demo' : 'production');
  await SecureStore.setItemAsync(PENDING_KEY, JSON.stringify({ email: email.trim(), password, at: Date.now() } satisfies Pending));
  if (Updates.isEnabled) await Updates.reloadAsync();
  else DevSettings.reload();
  return true;
}

/** The sign-in left by switchServerFor, read once and forgotten at once */
export async function takePendingSignIn(): Promise<{ email: string; password: string } | null> {
  const raw = await SecureStore.getItemAsync(PENDING_KEY).catch(() => null);
  if (!raw) return null;
  await SecureStore.deleteItemAsync(PENDING_KEY).catch(() => undefined);
  try {
    const pending = JSON.parse(raw) as Pending;
    if (Date.now() - pending.at > PENDING_FOR_MS || isDemoEmail(pending.email) !== IS_DEMO) return null;
    return { email: pending.email, password: pending.password };
  } catch {
    return null;
  }
}
