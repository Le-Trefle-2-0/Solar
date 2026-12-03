import * as Notifications from 'expo-notifications';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useSocket } from '@/lib/socket';
import type { Presence, Ticket } from '@/lib/types';

interface EcoutesContextValue {
  tickets: Ticket[];
  presence: Presence | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  byChannel: (channelId: string) => Ticket | undefined;
  /** Écoutes in progress assigned to me. */
  mine: Ticket[];
  /** Waiting for a volunteer (only those who may read every écoute receive them). */
  waiting: Ticket[];
  /** In progress with someone else. */
  others: Ticket[];
  /** Ended écoutes of mine whose transmission is still to write. */
  reports: Ticket[];
  /** My écoutes in progress with a message I have not read (also counted on the app's icon). */
  unread: Set<string>;
  /**
   * The active manager of the permanence (#334): assigns, reads and steps into every écoute.
   * A manager who came as a listener is a listener. (An older server: whoever may assign.)
   */
  manager: boolean;
}

const EcoutesContext = createContext<EcoutesContextValue | null>(null);

type Snapshot = { tickets: Ticket[]; presence: Presence } | { error: string };

async function fetchSnapshot(): Promise<Snapshot> {
  try {
    const [t, p] = await Promise.all([
      api<{ tickets: Ticket[] }>('/v1/tickets'),
      api<Presence>('/v1/permanence/presence'),
    ]);
    return { tickets: t.tickets ?? [], presence: p };
  } catch {
    return { error: 'Impossible de charger les écoutes. Tirez pour réessayer.' };
  }
}

/** The écoutes and the permanence in progress, kept current by the realtime service. */
export function EcoutesProvider({ children }: { children: ReactNode }) {
  const { me, can } = useSession();
  const { socket } = useSocket();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [presence, setPresence] = useState<Presence | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unread, setUnread] = useState<Set<string>>(() => new Set());

  const apply = useCallback((snapshot: Snapshot) => {
    if ('error' in snapshot) {
      setError(snapshot.error);
    } else {
      setTickets(snapshot.tickets);
      setPresence(snapshot.presence);
      setError(null);
    }
    setLoading(false);
  }, []);

  const refresh = useCallback(async () => apply(await fetchSnapshot()), [apply]);

  // Unread écoutes: the list's dots, and the icon's count
  const refreshUnread = useCallback(() => {
    api<{ channelIds: string[] }>('/v1/tickets/unread')
      .then(res => setUnread(new Set(res.channelIds ?? [])))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let active = true;
    void fetchSnapshot().then(snapshot => {
      if (active) apply(snapshot);
    });
    refreshUnread();
    return () => {
      active = false;
    };
  }, [apply, refreshUnread]);

  useEffect(() => {
    void Notifications.setBadgeCountAsync(unread.size).catch(() => undefined);
  }, [unread]);

  // Back in the app: what changed meanwhile
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void refresh();
        refreshUnread();
      }
    });
    return () => sub.remove();
  }, [refresh, refreshUnread]);

  // Assignments, new écoutes, endings, arrivals in the permanence: the list is read again
  useEffect(() => {
    if (!socket) return;
    const onChange = () => {
      void refresh();
      refreshUnread();
    };
    // permissionsUpdate: someone took or handed over the manager's role
    const events = ['connect', 'updateRequest', 'ticketStatusUpdate', 'ticketClosed', 'presenceUpdate', 'ticketVoice', 'permissionsUpdate'];
    for (const e of events) socket.on(e, onChange);
    // A message, or a conversation read (here or on the website): only the unread ones change
    socket.on('message', refreshUnread);
    socket.on('channelRead', refreshUnread);
    return () => {
      for (const e of events) socket.off(e, onChange);
      socket.off('message', refreshUnread);
      socket.off('channelRead', refreshUnread);
    };
  }, [socket, refresh, refreshUnread]);

  const value = useMemo<EcoutesContextValue>(() => {
    const myId = me?.id;
    const newestFirst = (a: Ticket, b: Ticket) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    const oldestFirst = (a: Ticket, b: Ticket) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    return {
      tickets,
      presence,
      loading,
      error,
      refresh,
      byChannel: (channelId: string) => tickets.find(t => t.channelId === channelId),
      mine: tickets.filter(t => t.statusName === 'started' && t.assignedUserId === myId).sort(newestFirst),
      waiting: tickets.filter(t => t.statusName === 'waiting').sort(oldestFirst),
      others: tickets.filter(t => t.statusName === 'started' && t.assignedUserId !== myId).sort(newestFirst),
      reports: tickets.filter(t => t.statusName === 'closed' && t.assignedUserId === myId).sort(newestFirst),
      unread,
      manager: can('tickets.attribute') && (presence?.me.manager ?? !!presence?.team),
    };
  }, [tickets, presence, loading, error, refresh, me?.id, unread, can]);

  return <EcoutesContext.Provider value={value}>{children}</EcoutesContext.Provider>;
}

export function useEcoutes(): EcoutesContextValue {
  const value = useContext(EcoutesContext);
  if (!value) throw new Error('useEcoutes outside EcoutesProvider');
  return value;
}
