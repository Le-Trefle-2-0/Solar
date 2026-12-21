"use client";

import React, {createContext, useCallback, useContext, useEffect, useRef, useState} from "react";
import {toast} from "sonner";
import {getJwt} from "@/lib/api";
import {AUDIO_PREFS_EVENT, isPushToTalkKey, readAudioPrefs} from "@/lib/audio-prefs";
import {playEvent} from "@/lib/sounds";
import {type VoiceParticipant, type VoiceRoomType, VoiceSession, type VoiceStatus, VOICE_ERRORS} from "@/lib/voice/session";

/**
 * Volunteer voice connection, kept while navigating the app (#78). One room at a time:
 * the permanence's voice channel or a one-to-one voice ticket.
 */

export interface ActiveVoiceRoom {
    type: VoiceRoomType;
    channelId: string;
    /** Shown in the sidebar, e.g. "Vocal de la permanence" or "Ticket-00042". */
    label: string;
    /** Listening in on a voice écoute at the volunteer's request: no microphone */
    support?: boolean;
}

interface VoiceContextValue {
    room: ActiveVoiceRoom | null;
    status: VoiceStatus;
    participants: VoiceParticipant[];
    muted: boolean;
    /** Push-to-talk (Paramètres > Audio): its key's name, null when off; `talking` while it is held. */
    pushToTalk: {label: string; talking: boolean} | null;
    /** Whether the room was joined (refusals and errors are shown as a toast) */
    join: (room: ActiveVoiceRoom) => Promise<boolean>;
    leave: () => void;
    toggleMute: () => void;
    /** The cameras on in the call (an interview), by participant; one's own included */
    videos: Record<string, MediaStream>;
    camera: boolean;
    toggleCamera: () => Promise<void>;
}

const VoiceContext = createContext<VoiceContextValue>({
    room: null,
    status: "idle",
    participants: [],
    muted: false,
    pushToTalk: null,
    join: async () => false,
    leave: () => undefined,
    toggleMute: () => undefined,
    videos: {},
    camera: false,
    toggleCamera: async () => undefined,
});

export const useVoice = () => useContext(VoiceContext);

export function VoiceProvider({children}: {children: React.ReactNode}) {
    const sessionRef = useRef<VoiceSession | null>(null);
    const [room, setRoom] = useState<ActiveVoiceRoom | null>(null);
    const [status, setStatus] = useState<VoiceStatus>("idle");
    const [participants, setParticipants] = useState<VoiceParticipant[]>([]);
    const [muted, setMuted] = useState(false);
    const [pushToTalk, setPushToTalk] = useState<{label: string; talking: boolean} | null>(null);
    const [videos, setVideos] = useState<Record<string, MediaStream>>({});
    const [camera, setCamera] = useState(false);

    const leave = useCallback(() => {
        if (sessionRef.current) playEvent("voiceLeave");
        sessionRef.current?.leave();
        sessionRef.current = null;
        setRoom(null);
        setParticipants([]);
        setMuted(false);
        setVideos({});
        setCamera(false);
        setStatus("idle");
    }, []);


    const join = useCallback(async (next: ActiveVoiceRoom) => {
        if (sessionRef.current) leave();
        const jwt = await getJwt();
        if (!jwt) {
            toast.error("Session expirée, reconnectez-vous.");
            return false;
        }
        setRoom(next);
        setVideos({});
        setCamera(false);
        // Muted from the start when asked, and always with push-to-talk: the key opens the microphone.
        // Listening in: no microphone at all
        const prefs = readAudioPrefs();
        const startMuted = !!next.support || prefs.muteOnJoin || prefs.pushToTalk;
        setMuted(startMuted);
        // The people in the call: joins and leaves after the first list are heard (Paramètres > Sons)
        let present: Set<string> | null = null;
        // Who listens in on this écoute: the volunteer is told when they come and go
        let supporters = new Map<string, string>();
        let connectedOnce = false;
        const session = new VoiceSession({type: next.type, channelId: next.channelId}, {jwt}, {
            onStatus: (s, error) => {
                if (sessionRef.current !== session) return;
                setStatus(s);
                if (s === "connected" && !connectedOnce) {
                    connectedOnce = true;
                    playEvent("voiceJoin");
                }
                if (s === "error" || s === "ended") {
                    if (error) (s === "error" ? toast.error : toast)(error);
                    sessionRef.current = null;
                    setRoom(null);
                    setParticipants([]);
                    setVideos({});
                    setCamera(false);
                }
            },
            onVideos: (all) => {
                if (sessionRef.current !== session) return;
                setVideos(all);
                setCamera(session.cameraOn);
            },
            onParticipants: (list) => {
                if (sessionRef.current !== session) return;
                setParticipants(list);
                if (!next.support) {
                    const now = new Map(list.filter(p => p.support && !p.self).map(p => [p.peerId, p.name]));
                    for (const [id, name] of now) {
                        if (!supporters.has(id)) toast(`${name} écoute l'appel en soutien`, {
                            description: "Micro coupé : la personne ne l'entend pas et n'en est pas informée.",
                        });
                    }
                    for (const [id, name] of supporters) {
                        if (!now.has(id) && list.length) toast(`${name} a quitté l'écoute en soutien`);
                    }
                    supporters = now;
                }
                const others = new Set(list.filter(p => !p.self).map(p => p.peerId));
                if (present) {
                    if ([...others].some(id => !present!.has(id))) playEvent("voiceJoin");
                    else if ([...present].some(id => !others.has(id))) playEvent("voiceLeave");
                }
                present = others;
            },
        }, !!next.support);
        session.muted = startMuted;
        sessionRef.current = session;
        await session.start();
        return sessionRef.current === session;
    }, [leave]);

    const toggleMute = useCallback(() => {
        const s = sessionRef.current;
        // Listening in: no microphone to open
        if (!s || room?.support) return;
        const next = !s.muted;
        setMuted(next);
        playEvent(next ? "voiceMute" : "voiceUnmute");
        void s.setMuted(next);
    }, [room?.support]);

    const toggleCamera = useCallback(async () => {
        const s = sessionRef.current;
        if (!s?.canVideo) return;
        try {
            await (s.cameraOn ? s.stopCamera() : s.startCamera());
        } catch {
            toast.error(VOICE_ERRORS.camera);
        }
        setCamera(s.cameraOn);
    }, []);

    // Push-to-talk: the microphone is on while the key is held, in this window (the desktop app's
    // window, or this tab, in front). Follows the settings during a call.
    useEffect(() => {
        // Listening in: no microphone, so no push-to-talk
        if (!room || room.support) return;
        let prefs = readAudioPrefs();
        let held = false;
        const set = (talking: boolean) => {
            const s = sessionRef.current;
            held = talking;
            setPushToTalk(prefs.pushToTalk ? {label: prefs.pushToTalkLabel, talking} : null);
            if (!s || s.muted === !talking) return;
            setMuted(!talking);
            void s.setMuted(!talking);
        };
        const onDown = (e: KeyboardEvent) => {
            if (!isPushToTalkKey(e, prefs)) return;
            e.preventDefault();
            if (!held) set(true);
        };
        const onUp = (e: KeyboardEvent) => {
            if (!prefs.pushToTalk || e.code !== prefs.pushToTalkCode || !held) return;
            e.preventDefault();
            set(false);
        };
        // The key released in another window is never seen here: muted when this one loses focus
        const onBlur = () => {
            if (held) set(false);
        };
        const onPrefs = () => {
            const was = prefs.pushToTalk;
            prefs = readAudioPrefs();
            setPushToTalk(prefs.pushToTalk ? {label: prefs.pushToTalkLabel, talking: held} : null);
            // Just turned on: the microphone closes until the key is held
            if (prefs.pushToTalk && !was) set(false);
        };
        setPushToTalk(prefs.pushToTalk ? {label: prefs.pushToTalkLabel, talking: false} : null);
        window.addEventListener("keydown", onDown, true);
        window.addEventListener("keyup", onUp, true);
        window.addEventListener("blur", onBlur);
        window.addEventListener(AUDIO_PREFS_EVENT, onPrefs);
        return () => {
            window.removeEventListener("keydown", onDown, true);
            window.removeEventListener("keyup", onUp, true);
            window.removeEventListener("blur", onBlur);
            window.removeEventListener(AUDIO_PREFS_EVENT, onPrefs);
            setPushToTalk(null);
        };
    }, [room]);

    // Leave cleanly when the tab closes
    useEffect(() => {
        const onUnload = () => sessionRef.current?.leave();
        window.addEventListener("beforeunload", onUnload);
        return () => window.removeEventListener("beforeunload", onUnload);
    }, []);

    return (
        <VoiceContext.Provider value={{room, status, participants, muted, pushToTalk, join, leave, toggleMute, videos, camera, toggleCamera}}>
            {children}
        </VoiceContext.Provider>
    );
}
