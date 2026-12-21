import {createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse} from 'http';
import {Server, type Socket} from 'socket.io';
import {timingSafeEqual, createHash} from 'crypto';

/**
 * Voice service (#78). Audio (and, in a recruitment interview, video) always goes through this
 * server (SFU): participants never learn each other's address (#255). Kinds of rooms:
 * - permanence: a multi-user voice channel tied to a permanence, open to every member;
 * - ticket: a one-to-one call between the volunteer handling a voice ticket and its visitor.
 *   When the volunteer asks for support, a manager may listen in ("support"): no microphone, and
 *   the visitor is never told, nor sent anything about them.
 * Who may join is always decided by the API (/v1/internal/voice/authorize).
 */

// ---- the mediasoup surface this service uses (injected, so tests can fake it) ----
export interface ProducerLike {
    id: string;
    paused: boolean;
    pause(): Promise<void>;
    resume(): Promise<void>;
    close(): void;
}

export interface ConsumerLike {
    id: string;
    kind: string;
    rtpParameters: unknown;
    type: string;
    producerPaused: boolean;
    resume(): Promise<void>;
    close(): void;
    on(event: 'producerclose' | 'transportclose', cb: () => void): void;
}

export interface TransportLike {
    id: string;
    iceParameters: unknown;
    iceCandidates: unknown;
    dtlsParameters: unknown;
    connect(o: {dtlsParameters: any}): Promise<void>;
    produce(o: {kind: 'audio' | 'video'; rtpParameters: any; appData?: Record<string, unknown>}): Promise<ProducerLike>;
    consume(o: {producerId: string; rtpCapabilities: any; paused: boolean}): Promise<ConsumerLike>;
    close(): void;
}

export interface RouterLike {
    rtpCapabilities: unknown;
    canConsume(o: {producerId: string; rtpCapabilities: any}): boolean;
    createWebRtcTransport(): Promise<TransportLike>;
    /** Calls back with the ids of producers currently speaking (optional). */
    observeSpeakers?(onSpeakers: (producerIds: string[]) => void): {addProducer(id: string): Promise<void>};
    close(): void;
}

export type RoomType = 'permanence' | 'ticket' | 'direct' | 'interview';
export const ROOM_TYPES: readonly RoomType[] = ['permanence', 'ticket', 'direct', 'interview'];
const isRoomType = (v: unknown): v is RoomType => ROOM_TYPES.includes(v as RoomType);
export type PeerRole = 'volunteer' | 'visitor' | 'support';
export type Grant = {allowed: true; role: PeerRole; userId: string | null; name: string} | {allowed: false; reason: string};

type VoiceParticipant = {peerId: string; name: string; muted: boolean};

/** What volunteers see about a room, through the WebSocket service (room-less "voiceState"). */
export type RoomState =
    | {type: 'permanence'; channelId: string; participants: VoiceParticipant[]}
    | {type: 'direct'; channelId: string; participants: VoiceParticipant[]}
    | {type: 'interview'; channelId: string; participants: VoiceParticipant[]}
    | {type: 'ticket'; channelId: string; volunteer: boolean; visitor: boolean; support: number};

export interface VoiceDeps {
    verifyJwt(token: string): Promise<{sub?: string; sid?: unknown} | null>;
    authorize(request: {room: {type: RoomType; channelId: string}; userId?: string; sid?: unknown; token?: unknown; support?: true}): Promise<Grant>;
    createRouter(): Promise<RouterLike>;
    publishState(state: RoomState): Promise<void>;
    internalSecret: string;
    corsOrigin?: string;
    log?: Pick<Console, 'log' | 'warn' | 'error'>;
}

const CHANNEL_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const isId = (v: unknown): v is string => typeof v === 'string' && ID_RE.test(v);
export const MAX_PERMANENCE_PEERS = 25;
/** A call in a private conversation: its two members */
export const MAX_DIRECT_PEERS = 2;
/** A recruitment interview: the person and up to four recruiters */
export const MAX_INTERVIEW_PEERS = 5;
/** The rooms where a camera may be turned on: a recruitment interview, face to face */
export const VIDEO_ROOMS: readonly RoomType[] = ['interview'];
/** Listening in on a ticket call, at the volunteer's request: a manager, two at most */
export const MAX_SUPPORT_PEERS = 2;

/** Per connection: a burst of EVENT_BURST events, then EVENT_RATE per second (as in the realtime service). */
export const EVENT_BURST = 30;
export const EVENT_RATE = 10;
/** Dropped events before the connection is closed. */
export const MAX_DROPPED_EVENTS = 200;
/** Joins per connection and per minute: each one asks the API, which does not rate-limit us. */
export const MAX_JOINS_PER_MINUTE = 10;

/** A visitor voice token as the API issues it (signature checked by the API at join). */
export function isWellFormedVoiceToken(token: unknown, now = Date.now()): boolean {
    if (!token || typeof token !== 'object') return false;
    const {channelId, exp, t} = token as Record<string, unknown>;
    const expiry = Number(exp);
    return typeof channelId === 'string' && CHANNEL_RE.test(channelId)
        && Number.isFinite(expiry) && expiry > now && expiry <= now + 60 * 60 * 1000
        && typeof t === 'string' && /^[a-f0-9]{64}$/.test(t);
}

/** Name shown to the other side of a ticket call: neither learns who the other is. */
const ticketAlias = (role: PeerRole) => (role === 'visitor' ? 'Visiteur' : 'Bénévole Écoutant');

interface Peer {
    id: string;
    socket: Socket;
    role: PeerRole;
    userId: string | null;
    name: string;
    muted: boolean;
    transports: Map<string, TransportLike>;
    producer: ProducerLike | null;
    /** Their camera, when on (video rooms only) */
    video: ProducerLike | null;
    consumers: Map<string, ConsumerLike>;
}

interface Room {
    key: string;
    type: RoomType;
    channelId: string;
    router: RouterLike;
    peers: Map<string, Peer>;
    speakers?: {addProducer(id: string): Promise<void>};
}

const safeEqual = (a: string, b: string) => {
    if (!b) return false;
    const h = (s: string) => createHash('sha256').update(s).digest();
    return timingSafeEqual(h(a), h(b));
};

export function createVoiceServer(deps: VoiceDeps): {httpServer: HttpServer; io: Server; rooms: Map<string, Room>} {
    const log = deps.log ?? console;
    const httpServer = createServer();
    const corsOrigin = deps.corsOrigin || '*';
    const io = new Server(httpServer, {
        cors: {origin: corsOrigin === '*' ? true : corsOrigin.split(','), credentials: true},
        maxHttpBufferSize: 64 * 1024,
    });
    const rooms = new Map<string, Room>();
    const peerOf = new Map<string, {room: Room; peer: Peer}>(); // socket id -> membership

    const keyOf = (type: RoomType, channelId: string) => `${type}:${channelId}`;

    /** Name of `peer` as seen by `viewer`: in a ticket call, the visitor and the team never learn each other's */
    const shownName = (room: Room, peer: Peer, viewer: Peer) =>
        room.type === 'ticket' && (peer.role === 'visitor') !== (viewer.role === 'visitor') ? ticketAlias(peer.role) : peer.name;

    /** Whether `viewer` learns that `peer` is there: never a visitor about someone listening in */
    const sees = (peer: Peer, viewer: Peer) => !(peer.role === 'support' && viewer.role === 'visitor');

    const describe = (room: Room, peer: Peer, viewer: Peer) => ({
        peerId: peer.id,
        name: shownName(room, peer, viewer),
        muted: peer.muted,
        producerId: peer.producer?.id ?? null,
        videoProducerId: peer.video?.id ?? null,
        ...(peer.role === 'support' ? {support: true} : {}),
    });

    /** An event about `peer` to the others in its room who may learn of them */
    const tellOthers = (room: Room, peer: Peer, event: string, data: unknown) => {
        for (const other of room.peers.values()) {
            if (other !== peer && sees(peer, other)) other.socket.emit(event, data);
        }
    };

    function stateOf(room: Room): RoomState {
        const peers = [...room.peers.values()];
        const participants = peers.map(p => ({peerId: p.id, name: p.name, muted: p.muted}));
        return room.type === 'permanence' ? {type: 'permanence', channelId: room.channelId, participants}
            : room.type === 'direct' ? {type: 'direct', channelId: room.channelId, participants}
            : room.type === 'interview' ? {type: 'interview', channelId: room.channelId, participants}
            : {
                type: 'ticket', channelId: room.channelId,
                volunteer: peers.some(p => p.role === 'volunteer'), visitor: peers.some(p => p.role === 'visitor'),
                support: peers.filter(p => p.role === 'support').length,
            };
    }

    async function publish(room: Room) {
        try {
            await deps.publishState(stateOf(room));
        } catch (e) {
            log.error('[voice] publish failed', e);
        }
    }

    function leave(socket: Socket) {
        const member = peerOf.get(socket.id);
        if (!member) return;
        const {room, peer} = member;
        // The volunteer left the call: whoever listened in for them leaves too
        if (room.type === 'ticket' && peer.role === 'volunteer') {
            queueMicrotask(() => endSupport(room.key));
        }
        peerOf.delete(socket.id);
        room.peers.delete(peer.id);
        for (const t of peer.transports.values()) {
            try {
                t.close(); // also closes its producer and consumers
            } catch {
                // already closed
            }
        }
        socket.leave(room.key);
        tellOthers(room, peer, 'peerLeft', {peerId: peer.id});
        if (room.peers.size === 0) {
            rooms.delete(room.key);
            try {
                room.router.close();
            } catch {
                // already closed
            }
        }
        void publish(room);
    }

    /** Ends a call for everyone in it. Returns whether the room existed. */
    function closeRoom(key: string): boolean {
        const room = rooms.get(key);
        if (!room) return false;
        io.to(room.key).emit('roomClosed', {});
        for (const peer of [...room.peers.values()]) {
            leave(peer.socket);
            peer.socket.disconnect(true);
        }
        return true;
    }

    /**
     * A member who may no longer be in any call (account closed or banned): every connection of
     * theirs leaves its room and is disconnected; the others' calls go on without them.
     */
    function disconnectUser(userId: string): number {
        const sockets = [...io.sockets.sockets.values()].filter(s => s.data.userId === userId);
        for (const socket of sockets) {
            socket.emit('removed', {});
            leave(socket);
            socket.disconnect(true);
        }
        return sockets.length;
    }

    /** The volunteer withdrew their request, or the call ended: whoever listens in leaves. */
    function endSupport(key: string): number {
        const room = rooms.get(key);
        if (!room) return 0;
        const listening = [...room.peers.values()].filter(p => p.role === 'support');
        for (const peer of listening) {
            peer.socket.emit('supportEnded', {});
            leave(peer.socket);
            peer.socket.disconnect(true);
        }
        return listening.length;
    }

    // ---- authentication: volunteer JWT, or a visitor voice token (checked again at join) ----
    io.use(async (socket, next) => {
        try {
            const auth = (socket.handshake.auth ?? {}) as Record<string, unknown>;
            if (typeof auth.jwt === 'string' && auth.jwt.length <= 8192) {
                const payload = await deps.verifyJwt(auth.jwt);
                if (isId(payload?.sub)) {
                    socket.data.userId = payload!.sub;
                    // Checked by the API at each join: signing out ends voice access too (#276)
                    socket.data.sid = payload!.sid;
                    return next();
                }
            }
            // Malformed or expired tokens are refused here, without asking the API
            if (isWellFormedVoiceToken(auth.voiceToken)) {
                socket.data.voiceToken = auth.voiceToken;
                return next();
            }
        } catch (e) {
            log.error('[voice] auth error', e);
        }
        next(new Error('Authentication error'));
    });

    io.on('connection', (socket) => {
        // Token bucket per connection: a flood of events is cut down, then the connection closed
        let tokens = EVENT_BURST;
        let refilledAt = Date.now();
        let dropped = 0;
        const allowEvent = () => {
            const now = Date.now();
            tokens = Math.min(EVENT_BURST, tokens + ((now - refilledAt) / 1000) * EVENT_RATE);
            refilledAt = now;
            if (tokens >= 1) {
                tokens -= 1;
                return true;
            }
            if (++dropped >= MAX_DROPPED_EVENTS) socket.disconnect(true);
            return false;
        };
        const joins: number[] = [];
        const allowJoin = (now = Date.now()) => {
            while (joins.length && now - joins[0] >= 60_000) joins.shift();
            if (joins.length >= MAX_JOINS_PER_MINUTE) return false;
            joins.push(now);
            return true;
        };

        const on = (event: string, handler: (payload: any, ack: (r: unknown) => void) => unknown) => {
            socket.on(event, async (...args: unknown[]) => {
                const last = args[args.length - 1];
                const ack = typeof last === 'function' ? (args.pop() as (r: unknown) => void) : () => undefined;
                if (!allowEvent()) {
                    try {
                        ack({error: 'rate_limited'});
                    } catch {
                        // nothing else to do
                    }
                    return;
                }
                try {
                    await handler(args[0], ack);
                } catch (e) {
                    log.error(`[voice] ${event} failed`, e);
                    try {
                        ack({error: 'internal_error'});
                    } catch {
                        // nothing else to do
                    }
                }
            });
        };
        const member = () => peerOf.get(socket.id);

        on('join', async (payload, ack) => {
            const type = payload?.room?.type;
            const channelId = payload?.room?.channelId;
            if (!isRoomType(type) || typeof channelId !== 'string' || !CHANNEL_RE.test(channelId)) {
                return ack({error: 'invalid_room'});
            }
            if (!allowJoin()) return ack({error: 'rate_limited'});
            // Listening in on a ticket call: members only, and the API decides
            const support = payload?.support === true;
            if (support && (type !== 'ticket' || !socket.data.userId)) return ack({error: 'forbidden'});
            const grant = await deps.authorize({
                room: {type, channelId},
                ...(socket.data.userId ? {userId: socket.data.userId, sid: socket.data.sid} : {token: socket.data.voiceToken}),
                ...(support ? {support: true as const} : {}),
            });
            if (!grant.allowed) return ack({error: grant.reason});
            if (support !== (grant.role === 'support')) return ack({error: 'forbidden'});

            if (member()) leave(socket);
            const key = keyOf(type, channelId);
            const existing = rooms.get(key);
            const others = existing ? [...existing.peers.values()] : [];
            // A ticket call is one volunteer and one visitor, and who listens in; a user joins only once
            if (type === 'ticket' && grant.role !== 'support' && others.some(p => p.role === grant.role)) return ack({error: 'room_full'});
            if (grant.role === 'support' && others.filter(p => p.role === 'support').length >= MAX_SUPPORT_PEERS) return ack({error: 'room_full'});
            // Support is for the volunteer: never alone with the person
            if (grant.role === 'support' && !others.some(p => p.role === 'volunteer')) return ack({error: 'no_volunteer'});
            if (type === 'permanence' && others.length >= MAX_PERMANENCE_PEERS) return ack({error: 'room_full'});
            if (type === 'direct' && others.length >= MAX_DIRECT_PEERS) return ack({error: 'room_full'});
            // A recruitment interview: the person, and a few recruiters
            if (type === 'interview' && (others.length >= MAX_INTERVIEW_PEERS
                || (grant.role === 'visitor' && others.some(p => p.role === 'visitor')))) return ack({error: 'room_full'});
            if (grant.userId && others.some(p => p.userId === grant.userId)) return ack({error: 'already_connected'});

            let room = existing;
            if (!room) {
                room = {key, type, channelId, router: await deps.createRouter(), peers: new Map()};
                const created = room;
                created.speakers = created.router.observeSpeakers?.((producerIds) => {
                    const speaking = [...created.peers.values()].filter(p => p.producer && producerIds.includes(p.producer.id)).map(p => p.id);
                    io.to(created.key).emit('speaking', {peerIds: speaking});
                });
                rooms.set(key, room);
            }
            const peer: Peer = {
                id: socket.id, socket, role: grant.role, userId: grant.userId, name: grant.name,
                muted: false, transports: new Map(), producer: null, video: null, consumers: new Map(),
            };
            room.peers.set(peer.id, peer);
            peerOf.set(socket.id, {room, peer});
            socket.join(key);

            for (const other of room.peers.values()) {
                if (other !== peer && sees(peer, other)) other.socket.emit('peerJoined', describe(room, peer, other));
            }
            ack({
                rtpCapabilities: room.router.rtpCapabilities,
                self: {peerId: peer.id, role: peer.role},
                peers: [...room.peers.values()].filter(p => p !== peer && sees(p, peer)).map(p => describe(room!, p, peer)),
            });
            void publish(room);
        });

        on('createTransport', async (_payload, ack) => {
            const m = member();
            if (!m) return ack({error: 'not_in_room'});
            if (m.peer.transports.size >= 2) return ack({error: 'too_many_transports'});
            const t = await m.room.router.createWebRtcTransport();
            m.peer.transports.set(t.id, t);
            ack({id: t.id, iceParameters: t.iceParameters, iceCandidates: t.iceCandidates, dtlsParameters: t.dtlsParameters});
        });

        on('connectTransport', async (payload, ack) => {
            const t = member()?.peer.transports.get(payload?.transportId);
            if (!t || !payload?.dtlsParameters || typeof payload.dtlsParameters !== 'object') return ack({error: 'invalid_transport'});
            await t.connect({dtlsParameters: payload.dtlsParameters});
            ack({ok: true});
        });

        on('produce', async (payload, ack) => {
            const m = member();
            const t = m?.peer.transports.get(payload?.transportId);
            if (!m || !t) return ack({error: 'invalid_transport'});
            const video = payload.kind === 'video';
            if (payload.kind !== 'audio' && !(video && VIDEO_ROOMS.includes(m.room.type))) return ack({error: 'audio_only'});
            // Listening in: never a microphone, nor a camera
            if (m.peer.role === 'support') return ack({error: 'listen_only'});
            if (video ? m.peer.video : m.peer.producer) return ack({error: 'already_producing'});
            if (!payload.rtpParameters || typeof payload.rtpParameters !== 'object') return ack({error: 'invalid_parameters'});
            const producer = await t.produce({kind: video ? 'video' : 'audio', rtpParameters: payload.rtpParameters});
            if (video) m.peer.video = producer;
            else {
                m.peer.producer = producer;
                await m.room.speakers?.addProducer(producer.id).catch(() => undefined);
            }
            tellOthers(m.room, m.peer, 'newProducer', {peerId: m.peer.id, producerId: producer.id, kind: video ? 'video' : 'audio'});
            ack({id: producer.id});
        });

        // The camera turned off: its viewers drop it (their consumers close with it)
        on('closeVideo', async (_payload, ack) => {
            const m = member();
            if (!m) return ack({error: 'not_in_room'});
            const camera = m.peer.video;
            m.peer.video = null;
            try {
                camera?.close();
            } catch {
                // already closed
            }
            tellOthers(m.room, m.peer, 'peerVideo', {peerId: m.peer.id, on: false});
            ack({ok: true});
        });

        on('consume', async (payload, ack) => {
            const m = member();
            const t = m?.peer.transports.get(payload?.transportId);
            if (!m || !t) return ack({error: 'invalid_transport'});
            // Only producers of the same room, never one's own
            const source = [...m.room.peers.values()].find(p => p !== m.peer && sees(p, m.peer)
                && (p.producer?.id === payload?.producerId || p.video?.id === payload?.producerId));
            const produced = source && (source.producer?.id === payload?.producerId ? source.producer : source.video);
            if (!source || !produced) return ack({error: 'unknown_producer'});
            if (!m.room.router.canConsume({producerId: produced.id, rtpCapabilities: payload.rtpCapabilities})) {
                return ack({error: 'incompatible'});
            }
            const consumer = await t.consume({producerId: produced.id, rtpCapabilities: payload.rtpCapabilities, paused: true});
            m.peer.consumers.set(consumer.id, consumer);
            const drop = () => {
                m.peer.consumers.delete(consumer.id);
                socket.emit('consumerClosed', {consumerId: consumer.id});
            };
            consumer.on('producerclose', drop);
            consumer.on('transportclose', () => m.peer.consumers.delete(consumer.id));
            ack({
                id: consumer.id, producerId: produced.id, peerId: source.id,
                kind: consumer.kind, rtpParameters: consumer.rtpParameters,
            });
        });

        on('resumeConsumer', async (payload, ack) => {
            const c = member()?.peer.consumers.get(payload?.consumerId);
            if (!c) return ack({error: 'unknown_consumer'});
            await c.resume();
            ack({ok: true});
        });

        on('setMuted', async (payload, ack) => {
            const m = member();
            if (!m || typeof payload?.muted !== 'boolean') return ack({error: 'invalid'});
            if (m.peer.role === 'support') return ack({error: 'listen_only'});
            m.peer.muted = payload.muted;
            if (m.peer.producer) await (payload.muted ? m.peer.producer.pause() : m.peer.producer.resume());
            io.to(m.room.key).emit('peerMuted', {peerId: m.peer.id, muted: m.peer.muted});
            ack({ok: true});
            void publish(m.room);
        });

        on('leave', (_payload, ack) => {
            leave(socket);
            ack({ok: true});
        });

        socket.on('disconnect', () => leave(socket));
    });

    // ---- HTTP: health, and the state of every room for the API (internal secret) ----
    httpServer.on('request', (req: IncomingMessage, res: ServerResponse) => {
        const raw = req.url || '';
        if (raw.startsWith('/socket.io')) return;
        const send = (status: number, body: unknown) => {
            if (res.headersSent) return;
            res.statusCode = status;
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify(body));
        };
        try {
            const path = raw.split('?')[0];
            if (req.method === 'GET' && path === '/health') return send(200, {ok: true});
            const internal = () => {
                const h = req.headers.authorization;
                const token = typeof h === 'string' && h.startsWith('Bearer ') ? h.slice(7) : '';
                return safeEqual(token, deps.internalSecret);
            };
            if (req.method === 'GET' && path === '/internal/status') {
                if (!internal()) return send(401, {error: 'unauthorized'});
                return send(200, {rooms: [...rooms.values()].map(stateOf)});
            }
            // The API ends a call (volunteer ended it, or the écoute was closed): everyone leaves
            if (req.method === 'POST' && path === '/internal/rooms/close') {
                if (!internal()) return send(401, {error: 'unauthorized'});
                let body = '';
                req.on('data', (chunk) => {
                    body += chunk;
                    if (body.length > 4096) req.destroy();
                });
                req.on('end', () => {
                    try {
                        const {type, channelId} = JSON.parse(body || '{}');
                        if (!isRoomType(type) || typeof channelId !== 'string' || !CHANNEL_RE.test(channelId)) {
                            return send(400, {error: 'invalid_room'});
                        }
                        send(200, {closed: closeRoom(keyOf(type, channelId))});
                    } catch {
                        send(400, {error: 'bad_json'});
                    }
                });
                return;
            }
            // An account closed or banned: the member leaves every call at once
            if (req.method === 'POST' && path === '/internal/users/disconnect') {
                if (!internal()) return send(401, {error: 'unauthorized'});
                let body = '';
                req.on('data', (chunk) => {
                    body += chunk;
                    if (body.length > 4096) req.destroy();
                });
                req.on('end', () => {
                    try {
                        const {userId} = JSON.parse(body || '{}');
                        if (!isId(userId)) return send(400, {error: 'invalid_user'});
                        send(200, {disconnected: disconnectUser(userId)});
                    } catch {
                        send(400, {error: 'bad_json'});
                    }
                });
                return;
            }
            // The volunteer withdrew their request for support: whoever listens in leaves
            if (req.method === 'POST' && path === '/internal/rooms/support/end') {
                if (!internal()) return send(401, {error: 'unauthorized'});
                let body = '';
                req.on('data', (chunk) => {
                    body += chunk;
                    if (body.length > 4096) req.destroy();
                });
                req.on('end', () => {
                    try {
                        const {channelId} = JSON.parse(body || '{}');
                        if (typeof channelId !== 'string' || !CHANNEL_RE.test(channelId)) return send(400, {error: 'invalid_room'});
                        send(200, {left: endSupport(keyOf('ticket', channelId))});
                    } catch {
                        send(400, {error: 'bad_json'});
                    }
                });
                return;
            }
            send(404, {error: 'not_found'});
        } catch (e) {
            log.error('[voice] http failed', e);
            send(500, {error: 'internal_error'});
        }
    });

    return {httpServer, io, rooms};
}
