'use client';

import React, {createContext, useContext, useEffect, useRef, useState} from "react";
import {getSocket, initSocket, joinChannel, leaveChannel} from "@/lib/socket";
import {apiFetch, getJwt} from "@/lib/api";
import {PERMISSION_METADATA} from "@/lib/permissions";
import {Socket} from "socket.io-client";
import {usePathname, useRouter} from "next/navigation";
import {toast} from "sonner";
import {ConnectionLost} from "@/components/connection-lost";

interface SocketContextProps {
    socket: Socket | null;
    currentChannelID: string | null;
    setChannelID: (id: string) => void;
    connected: boolean;
}

const SocketContext = createContext<SocketContextProps>({
    socket: null,
    currentChannelID: null,
    setChannelID: () => {
    },
    connected: false,
});

export const useSocket = () => useContext(SocketContext);

export const SocketProvider: React.FC<{ children: React.ReactNode }> = ({children}) => {
    const pathname = usePathname();
    const router = useRouter();
    const [socket, setSocket] = useState<Socket | null>(null);
    const [currentChannelID, setCurrentChannelID] = useState<string | null>(null);
    const [connected, setConnected] = useState(false);
    const [connecting, setConnecting] = useState(true);
    const [showOverlay, setShowOverlay] = useState(false);
    const [trouble, setTrouble] = useState(false);
    const currentPathRef = useRef<string>(pathname); // add ref
    const overlayTimerRef = useRef<NodeJS.Timeout | null>(null);
    const disconnectTimerRef = useRef<NodeJS.Timeout | null>(null);

    useEffect(() => {
        currentPathRef.current = pathname;
    }, [pathname]);

    useEffect(() => {
        if ('serviceWorker' in navigator) {
            const register = () => {
                navigator.serviceWorker.register('/sw.js').catch(err => console.error('SW registration failed:', err));
            };
            if (document.readyState === 'complete') {
                register();
            } else {
                window.addEventListener('load', register);
                return () => window.removeEventListener('load', register);
            }
        }
    }, []);

    useEffect(() => {
        let isMounted = true;
        const init = async () => {
            try {
                const token = await getJwt();
                if (!token) {
                    if (isMounted) {
                        console.warn('[ws] no JWT token found, retrying...');
                        setTimeout(init, 2000);
                    }
                    return;
                }
                // Signed in: the socket asks for its own fresh token at each connection
                const s = await initSocket();
                if (isMounted) {
                    setSocket(s);
                    setConnecting(false);
                }
            } catch (e) {
                console.error('[ws] failed to init socket', e);
                if (isMounted) setConnecting(false);
            }
        };
        init();
        return () => {
            isMounted = false;
        };
    }, []);

    useEffect(() => {
        if (!socket) return;

        // Initial state check based on current socket status
        const isConnected = socket.connected;
        setConnected(isConnected);
        setShowOverlay(!isConnected);
        if (!isConnected && !overlayTimerRef.current) {
            overlayTimerRef.current = setTimeout(() => setTrouble(true), 5000);
        }

        const onConnect = () => {
            setConnected(true);
            setConnecting(false);
            setShowOverlay(false);
            setTrouble(false);
            if (overlayTimerRef.current) {
                clearTimeout(overlayTimerRef.current);
                overlayTimerRef.current = null;
            }
            if (disconnectTimerRef.current) {
                clearTimeout(disconnectTimerRef.current);
                disconnectTimerRef.current = null;
            }
        };

        const onConnectError = () => {
            setConnected(false);
            setConnecting(false);
            // Refused (not a network hiccup): socket.io stops there, the recovery below goes on;
            // the screen says so at once
            if (!socket.active) {
                setShowOverlay(true);
                if (!overlayTimerRef.current) overlayTimerRef.current = setTimeout(() => setTrouble(true), 5000);
            }
        };

        const onDisconnect = (reason: string) => {
            setConnected(false);
            console.warn('[ws] disconnected:', reason);

            // Only our own disconnect (signing out) is not a loss: the server closing the
            // connection is one, and is reconnected below
            if (reason === 'io client disconnect') return;

            // Wait 2 seconds before showing overlay to handle micro-reconnections
            if (!disconnectTimerRef.current) {
                disconnectTimerRef.current = setTimeout(() => {
                    if (!socket.connected) {
                        setShowOverlay(true);
                        if (!overlayTimerRef.current) overlayTimerRef.current = setTimeout(() => setTrouble(true), 5000);
                    }
                }, 2000);
            }
        };

        const onReconnectAttempt = () => {
            setShowOverlay(true);
            if (!overlayTimerRef.current) overlayTimerRef.current = setTimeout(() => setTrouble(true), 5000);
        };

        const onReconnect = () => {
            setConnected(true);
            setShowOverlay(false);
            setTrouble(false);
            if (overlayTimerRef.current) {
                clearTimeout(overlayTimerRef.current);
                overlayTimerRef.current = null;
            }
        };

        // A ticket was created or (re)assigned: let the server re-check which channels we follow
        const onUpdateRequest = () => socket.emit('syncRooms');

        socket.on('connect', onConnect);
        socket.on('connect_error', onConnectError);
        socket.on('disconnect', onDisconnect);
        socket.on('updateRequest', onUpdateRequest);
        socket.io.on('reconnect_attempt', onReconnectAttempt);
        socket.io.on('reconnect', onReconnect);

        return () => {
            socket.off('updateRequest', onUpdateRequest);
            socket.off('connect', onConnect);
            socket.off('connect_error', onConnectError);
            socket.off('disconnect', onDisconnect);
            socket.io.off('reconnect_attempt', onReconnectAttempt);
            socket.io.off('reconnect', onReconnect);
            if (disconnectTimerRef.current) clearTimeout(disconnectTimerRef.current);
        };
    }, [socket]);

    // ---- Recovery: socket.io retries network losses by itself, but not a refused connection
    // (an expired token) nor one the server closed. Those are retried here, with a growing pause;
    // and whenever the network comes back, the window is shown again, or every 15 seconds, a
    // socket left disconnected is reconnected. Never after signing out (closeSocket).
    useEffect(() => {
        if (!socket) return;
        let retry: ReturnType<typeof setTimeout> | null = null;
        let delay = 1000;
        const ours = () => getSocket() === socket;
        const reconnect = () => {
            if (!ours() || socket.connected || socket.active) return;
            socket.connect();
        };
        const reconnectSoon = () => {
            if (retry || !ours() || socket.connected) return;
            retry = setTimeout(() => {
                retry = null;
                reconnect();
                delay = Math.min(delay * 2, 15_000);
            }, delay);
        };
        const onConnect = () => {
            delay = 1000;
            if (retry) clearTimeout(retry);
            retry = null;
        };
        const onConnectError = () => {
            if (!socket.active) reconnectSoon();
        };
        const onDisconnect = (reason: string) => {
            if (reason === 'io server disconnect') reconnectSoon();
        };
        const onVisible = () => {
            if (document.visibilityState === 'visible') reconnect();
        };
        socket.on('connect', onConnect);
        socket.on('connect_error', onConnectError);
        socket.on('disconnect', onDisconnect);
        window.addEventListener('online', reconnect);
        window.addEventListener('focus', reconnect);
        document.addEventListener('visibilitychange', onVisible);
        const watchdog = setInterval(reconnect, 15_000);
        return () => {
            socket.off('connect', onConnect);
            socket.off('connect_error', onConnectError);
            socket.off('disconnect', onDisconnect);
            window.removeEventListener('online', reconnect);
            window.removeEventListener('focus', reconnect);
            document.removeEventListener('visibilitychange', onVisible);
            clearInterval(watchdog);
            if (retry) clearTimeout(retry);
        };
    }, [socket]);

    useEffect(() => {
        if (!socket) return;

        const onMessage = async (data: any) => {
            const currentPath = currentPathRef.current;
            // ... (rest of onMessage)
            let channelID = "";
            if (currentPath.endsWith("/app/chat")) {
                channelID = "1";
            } else if (currentPath.startsWith("/app/ticket")) {
                const splits = currentPath.split("/");
                channelID = splits[splits.length - 1];
            }

            const msgLink = data.channel.id === "1"
                ? `/app/chat`
                : `/app/ticket/${data.channel.id}`;

            if (channelID === "" || data.channel.id === channelID) return;

            try {
                const res = await apiFetch(`/v1/channel/${data.channel.id}`);
                toast(null, {
                    description: (
                        <div onClick={() => router.push(msgLink)} className="cursor-pointer flex flex-col">
                            <code
                                className="bg-muted relative rounded px-[0.3rem] py-[0.2rem] font-mono text-sm font-semibold">
                                {data.author.name} - {res.name}
                            </code>
                            <h3 className="text-md text-gray-900 whitespace-pre-wrap break-words max-w-full">
                                {data.content}
                            </h3>
                        </div>
                    ),
                });
            } catch {
                // silent
            }
        };

        socket.on('message', onMessage);

        // A role was edited, reordered, deleted or (re)assigned: re-check the current page.
        const onPermissionsUpdate = async () => {
            const restrictedPages: Record<string, string> = {
                '/app/admin/roles': 'roles.manage',
                '/app/admin/users': 'management.manage_accounts',
                '/app/admin/history': 'management.ticket_history',
                '/app/admin/stats': 'management.view_stats',
                '/app/admin/settings': 'settings.manage',
                '/app/newsletters': 'newsletters.manage',
                '/app/recruitments': 'recruitments.manage',
            };
            const currentPath = currentPathRef.current;
            const required = Object.entries(restrictedPages).find(([route]) => currentPath.startsWith(route))?.[1];
            if (!required) return;

            try {
                const {permissions = []} = await apiFetch('/v1/auth/permissions');
                if (!permissions.includes('admin.sudo') && !permissions.includes(required)) {
                    toast.error("Vous n'avez plus accès à cette page.");
                    router.push('/app');
                }
            } catch {
                // Session gone: the next navigation will redirect to sign-in
            }
        };

        socket.on('permissionsUpdate', onPermissionsUpdate);

        return () => {
            socket.off('message', onMessage);
            socket.off('permissionsUpdate', onPermissionsUpdate);
            if (overlayTimerRef.current) {
                clearTimeout(overlayTimerRef.current);
                overlayTimerRef.current = null;
            }
        };
    }, [socket, router]);

    useEffect(() => {
        if (!socket) return;
        if (currentChannelID) {
            joinChannel(currentChannelID);
        }

        return () => {
            if (currentChannelID) {
                leaveChannel(currentChannelID);
            }
        };
    }, [currentChannelID, socket]);

    return (
        <SocketContext.Provider value={{socket, currentChannelID, setChannelID: setCurrentChannelID, connected}}>
            {/* The desktop app's loading screen, here too: shown with the server down */}
            {showOverlay && (
                <ConnectionLost trouble={trouble} onRetry={() => {
                    // Now, without waiting for the next automatic attempt (even in the middle of
                    // socket.io's own pause between two)
                    if (!socket || socket.connected) return;
                    if (socket.active) socket.disconnect();
                    socket.connect();
                }}/>
            )}
            {children}
        </SocketContext.Provider>
    );
};
