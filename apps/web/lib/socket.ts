import {io, Socket} from "socket.io-client";
import {clearJwtCache, getFreshJwt} from "@/lib/api";
import {browserServiceUrl} from '@/lib/service-url';

let socket: Socket | null = null;

/**
 * The realtime connection, made once. Its sign-in token is asked for at every (re)connection
 * attempt (auth as a function), never kept from the first one: a JWT lives 15 minutes, and an
 * expired one is refused, which socket.io does not retry by itself (context/Socket.tsx does).
 */
export async function initSocket(): Promise<Socket | null> {
    if (socket) return socket;

    // Build a robust base URL for Socket.IO origin
    // Priority:
    //  1) NEXT_PUBLIC_WS_URL when provided (full URL like https://ws.example.com)
    //  2) NEXT_PUBLIC_WS_HOST when provided (host[:port] like ws.example.com) → protocol inferred from window
    //  3) In local dev, http://localhost:5000 (common default for the WS service)
    //  4) Try to derive a ws.* subdomain from current location as a last resort in production
    let base: string | undefined;
    const envUrl = browserServiceUrl(process.env.NEXT_PUBLIC_WS_URL);
    const envHost = (process.env.NEXT_PUBLIC_WS_HOST || '').trim();

    if (envUrl) {
        base = envUrl;
    } else if (typeof window !== 'undefined' && envHost) {
        const proto = window.location.protocol === 'https:' ? 'https://' : 'http://';
        base = `${proto}${envHost}`;
    } else if (typeof window !== 'undefined') {
        const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
        if (isLocal) {
            base = 'http://localhost:3002';
        } else {
            // Attempt to derive a ws subdomain automatically (e.g., beta.example.com → ws.beta.example.com)
            const {protocol, hostname} = window.location;
            const proto = protocol === 'https:' ? 'https://' : 'http://';
            const derivedHost = hostname.startsWith('ws.') ? hostname : `ws.${hostname}`;
            base = `${proto}${derivedHost}`;
        }
    }
    if (!base) base = 'http://localhost:3002';

    // socket.io expects http(s) origin; normalize ws(s) → http(s)
    if (base.startsWith('ws://')) base = 'http://' + base.slice('ws://'.length);
    if (base.startsWith('wss://')) base = 'https://' + base.slice('wss://'.length);

    // In production with Traefik/Load Balancer, ensure we use the correct protocol
    // if the provided URL doesn't have one
    if (!base.startsWith('http')) {
        const proto = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'https://' : 'http://';
        base = `${proto}${base}`;
    }

     
    console.log('[ws] connecting to', base);
    const transportsEnv = (process.env.NEXT_PUBLIC_WS_TRANSPORTS || 'websocket,polling')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);

    // If we're on localhost and no explicit transport is set, prefer websocket
    const finalTransports = transportsEnv.length > 0 ? transportsEnv : ['websocket', 'polling'];

    const rejectUnauth = (process.env.NEXT_PUBLIC_WS_REJECT_UNAUTHORIZED || '').toLowerCase();
    const isLocal = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    const rejectUnauthorized = rejectUnauth ? rejectUnauth === 'true' : (process.env.NODE_ENV === 'production' && !isLocal);
    socket = io(base, {
        auth: (cb) => {
            void getFreshJwt().then(jwt => cb({jwt}), () => cb({}));
        },
        transports: finalTransports as any,
        upgrade: true, // Allow upgrading from polling to websocket if it was downgraded
        rememberUpgrade: true,
        withCredentials: true,
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 500,
        reconnectionDelayMax: 3000,
        randomizationFactor: 0.5,
        timeout: 20000,
        forceNew: false,
        rejectUnauthorized,
    });

    // Debug listeners to help diagnose connection issues
    socket.on('connect', () => {
         
        console.log('[ws] connected', socket?.id);
    });
    // A warning, not an error: the client retries by itself (service restarting, expired token)
    const onConnectError = (err: any) => {
        // Refused (an expired or revoked token): the next attempt asks for a new one
        if (/auth/i.test(String(err?.message))) clearJwtCache();
        console.warn('[ws] connect_error', err?.message || err, {
            base,
            transport: socket?.io?.engine?.transport?.name,
        });
    };
    socket.on('connect_error', onConnectError);
    socket.on('error', (err) => {
         
        console.error('[ws] error', err);
    });
    socket.io.on('reconnect_attempt', (attempt) => {
         
        console.warn('[ws] reconnect_attempt', attempt, {
            transport: socket?.io?.engine?.transport?.name
        });
    });
    socket.io.on('reconnect', (n) => {
         
        console.log('[ws] reconnected', n);
    });

    return socket;
}

export function joinChannel(channelID: string) {
    socket?.emit("listen", {id: channelID});
}

export function leaveChannel(channelID: string) {
    socket?.emit("leave", {id: channelID});
}

export function getSocket() {
    return socket;
}

export function closeSocket() {
    if (socket) {
        socket.disconnect();
        socket = null;
    }
}
