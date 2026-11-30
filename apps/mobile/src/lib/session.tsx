import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { api, ApiError, clearToken } from '@/lib/api';
import { unregisterPush } from '@/lib/notifications';
import { authClient } from '@/lib/auth';

/** The signed-in volunteer, as the API sees them (GET /v1/auth/get-session). */
export interface Me {
  id: string;
  name: string;
  email: string;
  /** Role names, comma-separated (several roles are possible). */
  role: string | null;
  image: string | null;
  /** Effective permissions, for what the screens offer; the API checks them again. */
  permissions: string[];
  isOwner: boolean;
}

type Status = 'loading' | 'signedOut' | 'signedIn';

interface SessionContextValue {
  status: Status;
  me: Me | null;
  /** Signed in, but the API refuses the account (suspended, documents to send…): why. */
  accessError: string | null;
  /** The volunteer's role names. */
  roles: string[];
  can: (permission: string) => boolean;
  /** Reads the account and permissions again (after a change of role, for example). */
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

/** What the API said about one signed-in account. */
interface Account {
  userId: string;
  me: Me | null;
  error: string | null;
}

async function fetchAccount(userId: string): Promise<Account> {
  try {
    const res = await api<{ user: Me }>('/v1/auth/get-session');
    return { userId, me: res.user, error: null };
  } catch (e) {
    // The API refused the account (suspended, documents missing…), or could not be reached
    return {
      userId,
      me: null,
      error: e instanceof ApiError && e.status !== 401
        ? 'Votre compte n’a pas accès à Solar pour le moment. Ouvrez le site pour en savoir plus.'
        : 'Impossible de joindre Solar. Vérifiez votre connexion.',
    };
  }
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const session = authClient.useSession();
  const userId = session.data?.user?.id ?? null;
  const [account, setAccount] = useState<Account | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void fetchAccount(userId).then(result => {
      if (active) setAccount(result);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  const refresh = useCallback(async () => {
    if (userId) setAccount(await fetchAccount(userId));
  }, [userId]);

  const signOut = useCallback(async () => {
    // While still signed in: the server removes this phone from the account
    await unregisterPush();
    await authClient.signOut();
    clearToken();
    setAccount(null);
  }, []);

  const value = useMemo<SessionContextValue>(() => {
    // Only the answer for the account signed in now counts
    const current = userId && account?.userId === userId ? account : null;
    const status: Status = session.isPending || (userId && !current)
      ? 'loading'
      : current?.me
        ? 'signedIn'
        : 'signedOut';
    const me = current?.me ?? null;
    const permissions = new Set(me?.permissions ?? []);
    return {
      status,
      me,
      accessError: current?.error ?? null,
      roles: (me?.role ?? '').split(',').map(r => r.trim()).filter(Boolean),
      can: (permission: string) => permissions.has('admin.sudo') || permissions.has(permission),
      refresh,
      signOut,
    };
  }, [session.isPending, userId, account, refresh, signOut]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession outside SessionProvider');
  return value;
}
