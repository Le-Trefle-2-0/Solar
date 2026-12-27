"use client";

import {Device} from "mediasoup-client";
import {microphoneConstraints, readAudioPrefs, routeAudio} from "@/lib/audio-prefs";
import type {Consumer, Producer, Transport} from "mediasoup-client/types";
import {io, type Socket} from "socket.io-client";
import {browserServiceUrl} from "@/lib/service-url";

/**
 * Browser side of a voice room (shared by the volunteer app, the widget and the public voice
 * page). Audio goes through the voice service; nobody connects directly to anyone.
 */

/** "direct": a call in a private conversation, between its two members */
export type VoiceRoomType = "permanence" | "ticket" | "direct" | "interview";
export type VoiceStatus = "idle" | "connecting" | "connected" | "reconnecting" | "ended" | "error";

export interface VoiceParticipant {
    peerId: string;
    name: string;
    muted: boolean;
    speaking: boolean;
    self?: boolean;
    /** Listening in on a voice écoute at the volunteer's request: no microphone (never sent to the person) */
    support?: boolean;
}

export interface VoiceSessionEvents {
    onStatus?: (status: VoiceStatus, error?: string) => void;
    onParticipants?: (participants: VoiceParticipant[]) => void;
    /** The cameras on, by participant (one's own included, under its peerId) */
    onVideos?: (videos: Record<string, MediaStream>) => void;
}

/** The rooms where a camera may be turned on (as the voice service allows) */
export const VIDEO_ROOMS: readonly VoiceRoomType[] = ["interview"];

export type VoiceAuth = {jwt: string} | {voiceToken: {channelId: string; exp: number; t: string}};

/** Readable French messages for the service's refusals. */
export const VOICE_ERRORS: Record<string, string> = {
    room_full: "L'appel est déjà complet.",
    already_connected: "Vous êtes déjà connecté à ce salon depuis un autre onglet.",
    no_voice_call: "Cet appel n'est pas (ou plus) disponible.",
    no_support_request: "Le bénévole ne demande plus de soutien sur cet appel.",
    no_volunteer: "Le bénévole n'est pas dans l'appel en ce moment.",
    invalid_token: "Ce lien d'appel n'est plus valable.",
    forbidden: "Vous n'avez pas accès à ce salon vocal.",
    api_unavailable: "Le service vocal est momentanément indisponible.",
    microphone: "L'accès au micro a été refusé. Autorisez-le dans votre navigateur pour parler.",
    camera: "La caméra n'a pas pu s'ouvrir : autorisez-la dans votre navigateur, ou vérifiez qu'une autre application ne l'utilise pas.",
    connection: "Impossible de joindre le service vocal.",
};

export function voiceServiceUrl(): string {
    const env = browserServiceUrl(process.env.NEXT_PUBLIC_VOICE_URL);
    if (env) return env.replace(/\/$/, "");
    return window.location.origin.replace(":3000", ":3003");
}

type Ack<T> = T & {error?: string};

export class VoiceSession {
    private socket: Socket | null = null;
    private device: Device | null = null;
    private sendTransport: Transport | null = null;
    private recvTransport: Transport | null = null;
    private producer: Producer | null = null;
    private stream: MediaStream | null = null;
    private consumers = new Map<string, {consumer: Consumer; audio: HTMLAudioElement | null; peerId: string}>();
    /** The cameras of the others, and one's own */
    private videos = new Map<string, MediaStream>();
    private camera: {stream: MediaStream; producer: Producer} | null = null;
    /** Producers announced before the receiving transport existed, and those already consumed. */
    private pendingProducers: string[] = [];
    private consumedProducers = new Set<string>();
    private participants = new Map<string, VoiceParticipant>();
    private selfId: string | null = null;
    private closed = false;
    private started = false;
    muted = false;

    /**
     * `listenOnly`: listening in on a voice écoute (support), at the volunteer's request: no
     * microphone is opened, nothing is sent; the volunteer sees who listens, the person never.
     */
    constructor(
        private readonly room: {type: VoiceRoomType; channelId: string},
        private readonly auth: VoiceAuth,
        private readonly events: VoiceSessionEvents = {},
        private readonly listenOnly = false,
    ) {
        if (listenOnly) this.muted = true;
    }

    private status(s: VoiceStatus, error?: string) {
        this.events.onStatus?.(s, error);
    }

    private emitParticipants() {
        this.events.onParticipants?.([...this.participants.values()]);
    }

    private emitVideos() {
        const all = Object.fromEntries(this.videos);
        if (this.camera && this.selfId) all[this.selfId] = this.camera.stream;
        this.events.onVideos?.(all);
    }

    /** Whether a camera may be turned on in this room */
    get canVideo() {
        return VIDEO_ROOMS.includes(this.room.type) && !this.listenOnly;
    }

    get cameraOn() {
        return !!this.camera;
    }

    /** Turns the camera on (in a video room, once connected). Throws "camera" when it cannot open. */
    async startCamera(): Promise<void> {
        if (!this.canVideo || this.camera || !this.sendTransport || this.closed) return;
        let stream: MediaStream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                video: {width: {ideal: 640}, height: {ideal: 480}, frameRate: {ideal: 24, max: 30}, facingMode: "user"},
                audio: false,
            });
        } catch {
            throw new Error("camera");
        }
        if (this.closed || !this.sendTransport) {
            stream.getTracks().forEach(t => t.stop());
            return;
        }
        const track = stream.getVideoTracks()[0];
        const producer = await this.sendTransport.produce({track, encodings: [{maxBitrate: 700_000}]});
        this.camera = {stream, producer};
        // Turned off from the browser (its own controls, a device unplugged): off for the others too
        track.addEventListener("ended", () => void this.stopCamera());
        this.emitVideos();
    }

    async stopCamera(): Promise<void> {
        const camera = this.camera;
        if (!camera) return;
        this.camera = null;
        try {
            camera.producer.close();
        } catch {
            // already closed
        }
        camera.stream.getTracks().forEach(t => t.stop());
        this.emitVideos();
        await this.request("closeVideo").catch(() => undefined);
    }

    private request<T>(event: string, payload?: unknown): Promise<Ack<T>> {
        return new Promise((resolve, reject) => {
            if (!this.socket) return reject(new Error("connection"));
            this.socket.timeout(10_000).emit(event, payload, (err: unknown, res: Ack<T>) => {
                if (err) return reject(new Error("connection"));
                if (res?.error) return reject(new Error(res.error));
                resolve(res);
            });
        });
    }

    async start(): Promise<void> {
        // One start per session: a second click never opens a second microphone (#261)
        if (this.started || this.closed) return;
        this.started = true;
        this.status("connecting");
        // Left while connecting: the microphone opened meanwhile is released at once (#261)
        const stillWanted = () => {
            if (this.closed) throw new Error("closed");
        };
        try {
            // Microphone first: nothing is joined if the visitor refuses it. Listening in: none at all
            if (!this.listenOnly) {
                try {
                    // The microphone and processing chosen in Paramètres > Audio
                    this.stream = await navigator.mediaDevices.getUserMedia({
                        audio: microphoneConstraints(readAudioPrefs()),
                        video: false,
                    });
                } catch {
                    throw new Error("microphone");
                }
                stillWanted();
                // Muted before joining (Paramètres > Audio): not a sound goes out until unmuted
                const own = this.stream.getAudioTracks()[0];
                if (own) own.enabled = !this.muted;
            }

            this.socket = io(voiceServiceUrl(), {
                auth: this.auth,
                transports: ["websocket", "polling"],
                reconnection: false,
                withCredentials: true,
            });
            await new Promise<void>((resolve, reject) => {
                this.socket!.once("connect", () => resolve());
                this.socket!.once("connect_error", () => reject(new Error("connection")));
            });
            stillWanted();
            this.listen();

            const joined = await this.request<{
                rtpCapabilities: any;
                self: {peerId: string};
                peers: {peerId: string; name: string; muted: boolean; producerId: string | null; videoProducerId?: string | null; support?: boolean}[];
            }>("join", {room: this.room, ...(this.listenOnly ? {support: true} : {})});
            this.selfId = joined.self.peerId;
            this.participants.set(this.selfId, {
                peerId: this.selfId, name: "Vous", muted: this.muted, speaking: false, self: true,
                ...(this.listenOnly ? {support: true} : {}),
            });
            for (const p of joined.peers) {
                this.participants.set(p.peerId, {peerId: p.peerId, name: p.name, muted: p.muted, speaking: false, ...(p.support ? {support: true} : {})});
            }
            this.emitParticipants();

            this.device = new Device();
            await this.device.load({routerRtpCapabilities: joined.rtpCapabilities});
            this.recvTransport = await this.createTransport("recv");
            if (this.stream) {
                this.sendTransport = await this.createTransport("send");
                const track = this.stream.getAudioTracks()[0];
                this.producer = await this.sendTransport.produce({track, codecOptions: {opusStereo: false, opusDtx: true}});
                // The others see the muted microphone from the start
                if (this.muted) await this.request("setMuted", {muted: true}).catch(() => undefined);
            }

            for (const p of joined.peers) {
                if (p.producerId) await this.consume(p.producerId);
                if (p.videoProducerId) await this.consume(p.videoProducerId).catch(() => undefined);
            }
            // Someone who started speaking while the transports were being set up: heard too
            for (const producerId of this.pendingProducers.splice(0)) await this.consume(producerId).catch(() => undefined);
            if (!this.closed) this.status("connected");
        } catch (e: any) {
            const code = e?.message || "connection";
            const left = this.closed;
            this.cleanup();
            if (!left && code !== "closed") this.status("error", VOICE_ERRORS[code] || VOICE_ERRORS.connection);
        }
    }

    private async createTransport(direction: "send" | "recv"): Promise<Transport> {
        const params = await this.request<any>("createTransport", {direction});
        const transport = direction === "send"
            ? this.device!.createSendTransport(params)
            : this.device!.createRecvTransport(params);
        transport.on("connect", ({dtlsParameters}, callback, errback) => {
            this.request("connectTransport", {transportId: transport.id, dtlsParameters}).then(() => callback(), errback);
        });
        if (direction === "send") {
            transport.on("produce", ({kind, rtpParameters}, callback, errback) => {
                this.request<{id: string}>("produce", {transportId: transport.id, kind, rtpParameters})
                    .then(({id}) => callback({id}), errback);
            });
        }
        transport.on("connectionstatechange", (state) => {
            if (this.closed) return;
            if (state === "disconnected") this.status("reconnecting");
            if (state === "connected") this.status("connected");
            if (state === "failed") {
                this.cleanup();
                this.status("error", VOICE_ERRORS.connection);
            }
        });
        return transport;
    }

    private async consume(producerId: string) {
        if (!this.recvTransport || !this.device) {
            // Not ready yet: consumed once start() has set up the transports
            if (!this.pendingProducers.includes(producerId)) this.pendingProducers.push(producerId);
            return;
        }
        // Announced twice (in the join answer and as an event): one consumer only
        if (this.consumedProducers.has(producerId)) return;
        this.consumedProducers.add(producerId);
        const params = await this.request<{id: string; producerId: string; peerId: string; kind: "audio" | "video"; rtpParameters: any}>(
            "consume", {transportId: this.recvTransport.id, producerId, rtpCapabilities: this.device.rtpCapabilities},
        );
        const consumer = await this.recvTransport.consume({
            id: params.id, producerId: params.producerId, kind: params.kind, rtpParameters: params.rtpParameters,
        });
        if (params.kind === "video") {
            this.consumers.set(consumer.id, {consumer, audio: null, peerId: params.peerId});
            this.videos.set(params.peerId, new MediaStream([consumer.track]));
            await this.request("resumeConsumer", {consumerId: consumer.id});
            this.emitVideos();
            return;
        }
        const audio = new Audio();
        audio.autoplay = true;
        audio.srcObject = new MediaStream([consumer.track]);
        // The speakers and volume chosen in Paramètres > Audio
        await routeAudio(audio, readAudioPrefs());
        audio.play().catch(() => undefined);
        this.consumers.set(consumer.id, {consumer, audio, peerId: params.peerId});
        await this.request("resumeConsumer", {consumerId: consumer.id});
    }

    private listen() {
        const s = this.socket!;
        s.on("peerJoined", (p: {peerId: string; name: string; muted: boolean; support?: boolean}) => {
            this.participants.set(p.peerId, {peerId: p.peerId, name: p.name, muted: p.muted, speaking: false, ...(p.support ? {support: true} : {})});
            this.emitParticipants();
        });
        s.on("peerLeft", ({peerId}: {peerId: string}) => {
            this.participants.delete(peerId);
            for (const [id, c] of this.consumers) {
                if (c.peerId === peerId) this.dropConsumer(id);
            }
            this.emitParticipants();
        });
        s.on("newProducer", ({producerId}: {producerId: string}) => {
            this.consume(producerId).catch(() => undefined);
        });
        s.on("consumerClosed", ({consumerId}: {consumerId: string}) => this.dropConsumer(consumerId));
        // A camera turned off: its picture goes (its consumer closes too)
        s.on("peerVideo", ({peerId, on}: {peerId: string; on: boolean}) => {
            if (on || !this.videos.has(peerId)) return;
            for (const [id, c] of this.consumers) {
                if (c.peerId === peerId && !c.audio) this.dropConsumer(id);
            }
            this.videos.delete(peerId);
            this.emitVideos();
        });
        s.on("peerMuted", ({peerId, muted}: {peerId: string; muted: boolean}) => {
            const p = this.participants.get(peerId);
            if (p) p.muted = muted;
            this.emitParticipants();
        });
        s.on("speaking", ({peerIds}: {peerIds: string[]}) => {
            for (const p of this.participants.values()) p.speaking = peerIds.includes(p.peerId);
            this.emitParticipants();
        });
        // Listening in: the volunteer withdrew their request, or left the call
        s.on("supportEnded", () => {
            if (this.closed) return;
            this.cleanup();
            this.status("ended", "Le bénévole n'a plus besoin de soutien : vous avez quitté l'appel.");
        });
        // The volunteer ended the call, or the écoute was closed
        s.on("roomClosed", () => {
            if (this.closed) return;
            this.cleanup();
            this.status("ended", "L'appel est terminé.");
        });
        s.on("disconnect", () => {
            if (this.closed) return;
            this.cleanup();
            this.status("ended");
        });
    }

    private dropConsumer(id: string) {
        const c = this.consumers.get(id);
        if (!c) return;
        c.consumer.close();
        if (c.audio) c.audio.srcObject = null;
        else if (this.videos.has(c.peerId)) {
            this.videos.delete(c.peerId);
            this.emitVideos();
        }
        this.consumers.delete(id);
    }

    async setMuted(muted: boolean) {
        // Listening in: never a microphone
        if (this.listenOnly) return;
        this.muted = muted;
        const track = this.stream?.getAudioTracks()[0];
        if (track) track.enabled = !muted;
        if (this.selfId) {
            const me = this.participants.get(this.selfId);
            if (me) me.muted = muted;
            this.emitParticipants();
        }
        await this.request("setMuted", {muted}).catch(() => undefined);
    }

    leave() {
        if (this.closed) return;
        this.socket?.emit("leave", {});
        this.cleanup();
        this.status("ended");
    }

    private cleanup() {
        this.closed = true;
        // Also when leaving while start() still waits: whatever it opened is closed here or by
        // start() itself as soon as it resumes
        for (const id of [...this.consumers.keys()]) this.dropConsumer(id);
        this.pendingProducers = [];
        this.consumedProducers.clear();
        if (this.camera) {
            this.camera.stream.getTracks().forEach(t => t.stop());
            this.camera = null;
        }
        this.videos.clear();
        this.events.onVideos?.({});
        try {
            this.producer?.close();
            this.sendTransport?.close();
            this.recvTransport?.close();
        } catch {
            // already closed
        }
        this.stream?.getTracks().forEach(t => t.stop());
        this.stream = null;
        this.socket?.removeAllListeners();
        this.socket?.disconnect();
        this.socket = null;
        this.participants.clear();
        this.emitParticipants();
    }
}
