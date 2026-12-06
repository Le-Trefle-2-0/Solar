import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { api } from '@/lib/api';
import { useSocket } from '@/lib/socket';

/** A conversation every member shares (GET /v1/channels/shared). */
export interface SharedChannel {
  id: string;
  name: string;
  /** Chat bénévoles, when its messages also go to and come from a Discord channel */
  bridged: boolean;
  unread: boolean;
  /** Mentions of me not read yet */
  mentions: number;
  latest: { author: string | null; preview: string; at: string } | null;
}

interface SharedSummary {
  channels: SharedChannel[];
  /** The channel the Permanence tab shows */
  permanence: { channelId: string; unread: boolean; mentions: number } | null;
}

interface SharedChannelsValue extends SharedSummary {
  loaded: boolean;
  error: boolean;
  refresh: () => void;
  /** Discussions with something unread (the tab's badge) */
  unreadCount: number;
  /** Mentions of me waiting in them */
  mentionCount: number;
  /** Tells which shared conversation is on screen: it never shows as unread meanwhile */
  setShown: (channelId: string, shown: boolean) => void;
}

const SharedChannelsContext = createContext<SharedChannelsValue>({
  channels: [],
  permanence: null,
  loaded: false,
  error: false,
  refresh: () => undefined,
  unreadCount: 0,
  mentionCount: 0,
  setShown: () => undefined,
});

/** The shared channels, whose rooms the provider never leaves */
const STAY_IN = new Set(['1', 'benevoles']);

/** Several events at once (a message, then its read mark) make one request. */
const REFRESH_DELAY_MS = 400;

/**
 * Discussion BE libre, Chat bénévoles and the permanence's chat, as the website's sidebar shows them:
 * their latest message, unread marks and mentions, kept current by the realtime service. The
 * provider stays in those channels' rooms, so their messages reach it from any tab.
 */
export function SharedChannelsProvider({ children }: { children: ReactNode }) {
  const { socket } = useSocket();
  const [summary, setSummary] = useState<SharedSummary>({ channels: [], permanence: null });
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [shown, setShownIds] = useState<ReadonlySet<string>>(() => new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(() => {
    api<SharedSummary>('/v1/channels/shared')
      .then(res => {
        setSummary({ channels: res.channels ?? [], permanence: res.permanence ?? null });
        setError(false);
      })
      .catch(() => setError(true))
      .finally(() => setLoaded(true));
  }, []);

  const refresh = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(load, REFRESH_DELAY_MS);
  }, [load]);

  useEffect(() => {
    load();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [load]);

  // Back in the app: what was said meanwhile
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const roomIds = useMemo(
    () => [...summary.channels.map(c => c.id), ...(summary.permanence ? [summary.permanence.channelId] : [])],
    [summary],
  );
  const roomKey = roomIds.join(',');

  // In the rooms of those channels, to hear of their messages; out of a permanence's once it moves on
  useEffect(() => {
    if (!socket || !roomKey) return;
    const rooms = roomKey.split(',');
    const listen = () => rooms.forEach(id => socket.emit('listen', { id }, () => undefined));
    listen();
    socket.on('connect', listen);
    return () => {
      socket.off('connect', listen);
      // Discussion BE libre and Chat bénévoles stay: only a permanence's channel is ever left
      rooms.filter(id => !STAY_IN.has(id)).forEach(id => socket.emit('leave', { id }));
    };
  }, [socket, roomKey]);

  useEffect(() => {
    if (!socket) return;
    const ids = new Set(roomKey.split(','));
    const onMessage = (m: { channel?: { id?: string } }) => {
      if (m?.channel?.id && ids.has(m.channel.id)) refresh();
    };
    const onChannel = (p: { channelId?: string }) => {
      if (!p?.channelId || ids.has(p.channelId)) refresh();
    };
    // presenceUpdate: a permanence starting or ending changes the Permanence tab's channel
    const events = ['connect', 'presenceUpdate', 'messageDelete', 'channelPurged'];
    socket.on('message', onMessage);
    socket.on('channelRead', onChannel);
    socket.on('mention', onChannel);
    for (const e of events) socket.on(e, refresh);
    return () => {
      socket.off('message', onMessage);
      socket.off('channelRead', onChannel);
      socket.off('mention', onChannel);
      for (const e of events) socket.off(e, refresh);
    };
  }, [socket, roomKey, refresh]);

  const setShown = useCallback((channelId: string, on: boolean) => {
    setShownIds(prev => {
      if (prev.has(channelId) === on) return prev;
      const next = new Set(prev);
      if (on) next.add(channelId);
      else next.delete(channelId);
      return next;
    });
  }, []);

  const value = useMemo<SharedChannelsValue>(() => {
    // On screen: read as it comes, whatever the last summary said
    const channels = summary.channels.map(c => (shown.has(c.id) ? { ...c, unread: false, mentions: 0 } : c));
    const permanence = summary.permanence && shown.has(summary.permanence.channelId)
      ? { ...summary.permanence, unread: false, mentions: 0 }
      : summary.permanence;
    return {
      channels,
      permanence,
      loaded,
      error,
      refresh: load,
      unreadCount: channels.filter(c => c.unread || c.mentions > 0).length,
      mentionCount: channels.reduce((n, c) => n + c.mentions, 0),
      setShown,
    };
  }, [summary, shown, loaded, error, load, setShown]);

  return <SharedChannelsContext.Provider value={value}>{children}</SharedChannelsContext.Provider>;
}

export const useSharedChannels = () => useContext(SharedChannelsContext);

/**
 * A tab's badge: the number of mentions of me when there are some, an empty badge (a dot) when only
 * unread, nothing otherwise.
 */
export function badgeOf(unread: boolean, mentions: number): { show: boolean; text?: string } {
  if (mentions > 0) return { show: true, text: mentions > 99 ? '99+' : String(mentions) };
  return { show: unread };
}

/** Whether a conversation is one the provider follows: it then stays in its room when closed. */
export const isSharedRoom = (channelId: string, permanenceChannelId: string | null | undefined) =>
  STAY_IN.has(channelId) || channelId === permanenceChannelId;
