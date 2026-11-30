import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { io, type Socket } from 'socket.io-client';

import { getToken } from '@/lib/api';
import { WS_URL } from '@/lib/config';

const SocketContext = createContext<{ socket: Socket | null; connected: boolean }>({ socket: null, connected: false });

/**
 * The realtime connection (messages, assignments, presence), while signed in. Each connection,
 * reconnections included, asks for a fresh token: they only last 15 minutes.
 */
export function SocketProvider({ children }: { children: ReactNode }) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const s = io(WS_URL, {
      transports: ['websocket'],
      auth: (cb) => {
        void getToken().then(jwt => cb({ jwt }));
      },
      reconnectionDelayMax: 10_000,
    });
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    // The connection is an external system: the effect creates it and hands it to the screens
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSocket(s);

    // Back from the background: reconnect at once rather than at the next retry
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active' && !s.connected) s.connect();
    });

    return () => {
      sub.remove();
      s.off('connect', onConnect);
      s.off('disconnect', onDisconnect);
      s.disconnect();
      setSocket(null);
    };
  }, []);

  return <SocketContext.Provider value={{ socket, connected }}>{children}</SocketContext.Provider>;
}

export const useSocket = () => useContext(SocketContext);

/** Runs `handler` on a realtime event while the component is shown. */
export function useSocketEvent<T = unknown>(event: string, handler: (payload: T) => void) {
  const { socket } = useSocket();
  useEffect(() => {
    if (!socket) return;
    const listener = (payload: T) => handler(payload);
    socket.on(event, listener);
    return () => {
      socket.off(event, listener);
    };
  }, [socket, event, handler]);
}
