"use client";

import {useCallback, useEffect, useRef, useState, useSyncExternalStore} from "react";
import {Mic, MicOff, Volume2} from "lucide-react";
import {toast} from "sonner";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Button, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch} from "@/components/ui";
import {Slider} from "@/components/ui/slider";
import {
    type AudioPrefs,
    canChooseOutput,
    DEFAULT_AUDIO_PREFS,
    microphoneConstraints,
    readAudioPrefs,
    routeAudio,
    updateAudioPrefs,
} from "@/lib/audio-prefs";

/** Radix's Select has no empty value: this one stands for "the system's default". */
const SYSTEM = "__system";

type Devices = { inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[]; named: boolean };

const PROCESSING: { key: "noiseSuppression" | "echoCancellation" | "autoGainControl"; label: string; help: string }[] = [
    {key: "noiseSuppression", label: "Réduction du bruit", help: "Atténue les bruits de fond (clavier, ventilation, rue)."},
    {key: "echoCancellation", label: "Suppression de l'écho", help: "Évite que la personne s'entende dans vos haut-parleurs. À garder sans casque."},
    {key: "autoGainControl", label: "Volume du micro automatique", help: "Égalise votre voix quand vous vous éloignez ou vous rapprochez du micro."},
];

/** A short two-note chime on the chosen speakers, at the chosen volume. */
async function playTestSound(prefs: AudioPrefs) {
    const context = new AudioContext();
    const destination = context.createMediaStreamDestination();
    const gain = context.createGain();
    gain.connect(destination);
    for (const [i, frequency] of [660, 880].entries()) {
        const osc = context.createOscillator();
        osc.frequency.value = frequency;
        osc.connect(gain);
        const at = context.currentTime + i * 0.25;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.3, at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
        osc.start(at);
        osc.stop(at + 0.24);
    }
    const audio = new Audio();
    audio.srcObject = destination.stream;
    await routeAudio(audio, prefs);
    await audio.play();
    setTimeout(() => {
        audio.srcObject = null;
        void context.close();
    }, 800);
}

/** The microphone, speakers, volume and voice processing used for calls on this device. */
/** Device lists and saved choices only exist in the browser: nothing is drawn by the server. */
const useMounted = () => useSyncExternalStore(() => () => undefined, () => true, () => false);

export function AudioSettings() {
    return useMounted() ? <InnerAudioSettings/> : null;
}

function InnerAudioSettings() {
    const [prefs, setPrefs] = useState<AudioPrefs>(readAudioPrefs);
    const [devices, setDevices] = useState<Devices>({inputs: [], outputs: [], named: false});
    const [testing, setTesting] = useState(false);
    const [level, setLevel] = useState(0);
    const test = useRef<{ stream: MediaStream; context: AudioContext; frame: number } | null>(null);
    const outputChoice = canChooseOutput();

    // Merged into the saved choices, which the "Micro" card shares
    const update = (patch: Partial<AudioPrefs>) => setPrefs(updateAudioPrefs(patch));

    const listDevices = useCallback(async () => {
        if (!navigator.mediaDevices?.enumerateDevices) return;
        const all = await navigator.mediaDevices.enumerateDevices();
        // "default" and "communications" (Chrome on Windows) repeat a real device: the system's choice covers them
        const real = (d: MediaDeviceInfo) => d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications";
        setDevices({
            inputs: all.filter(d => d.kind === "audioinput" && real(d)),
            outputs: all.filter(d => d.kind === "audiooutput" && real(d)),
            // Names only come once the page may use the microphone
            named: all.some(d => d.label),
        });
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the browser's device list once shown
        void listDevices();
        navigator.mediaDevices?.addEventListener?.("devicechange", listDevices);
        return () => navigator.mediaDevices?.removeEventListener?.("devicechange", listDevices);
    }, [listDevices]);

    const stopTest = useCallback(() => {
        const t = test.current;
        if (!t) return;
        cancelAnimationFrame(t.frame);
        t.stream.getTracks().forEach(track => track.stop());
        void t.context.close();
        test.current = null;
        setTesting(false);
        setLevel(0);
    }, []);

    useEffect(() => stopTest, [stopTest]);

    /** Opens the chosen microphone and shows its level, without sending anything anywhere. */
    const startTest = async () => {
        stopTest();
        try {
            const stream = await navigator.mediaDevices.getUserMedia({audio: microphoneConstraints(prefs), video: false});
            const context = new AudioContext();
            const analyser = context.createAnalyser();
            analyser.fftSize = 512;
            context.createMediaStreamSource(stream).connect(analyser);
            const samples = new Float32Array(analyser.fftSize);
            const tick = () => {
                analyser.getFloatTimeDomainData(samples);
                const rms = Math.sqrt(samples.reduce((n, v) => n + v * v, 0) / samples.length);
                setLevel(Math.min(1, rms * 6));
                if (test.current) test.current.frame = requestAnimationFrame(tick);
            };
            test.current = {stream, context, frame: requestAnimationFrame(tick)};
            setTesting(true);
            void listDevices();
        } catch {
            toast.error("Le micro n'a pas pu être ouvert", {
                description: "Autorisez l'accès au micro pour ce site (icône à gauche de l'adresse), puis réessayez.",
            });
        }
    };

    const deviceName = (d: MediaDeviceInfo, i: number, kind: string) => d.label || `${kind} ${i + 1}`;

    return (
        <Card>
            <CardHeader>
                <CardTitle>Micro et haut-parleurs</CardTitle>
                <CardDescription>
                    Utilisés pour les appels vocaux sur cet appareil, à partir du prochain appel.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
                {!devices.named && (
                    <div className="flex flex-col gap-2 rounded-md border border-dashed p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-muted-foreground">Pour voir le nom de vos appareils, autorisez l&apos;accès au micro.</p>
                        <Button size="sm" variant="outline" onClick={startTest}>Autoriser le micro</Button>
                    </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                        <Label htmlFor="audio-input">Micro</Label>
                        <Select value={prefs.inputDeviceId || SYSTEM}
                                onValueChange={v => {
                                    update({inputDeviceId: v === SYSTEM ? "" : v});
                                    if (testing) stopTest();
                                }}>
                            <SelectTrigger id="audio-input" className="w-full"><SelectValue/></SelectTrigger>
                            <SelectContent>
                                <SelectItem value={SYSTEM}>Micro par défaut du système</SelectItem>
                                {devices.inputs.map((d, i) => (
                                    <SelectItem key={d.deviceId} value={d.deviceId}>{deviceName(d, i, "Micro")}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="audio-output">Haut-parleurs ou casque</Label>
                        <Select value={prefs.outputDeviceId || SYSTEM} disabled={!outputChoice}
                                onValueChange={v => update({outputDeviceId: v === SYSTEM ? "" : v})}>
                            <SelectTrigger id="audio-output" className="w-full"><SelectValue/></SelectTrigger>
                            <SelectContent>
                                <SelectItem value={SYSTEM}>Sortie par défaut du système</SelectItem>
                                {devices.outputs.map((d, i) => (
                                    <SelectItem key={d.deviceId} value={d.deviceId}>{deviceName(d, i, "Sortie")}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        {!outputChoice && (
                            <p className="text-xs text-muted-foreground">
                                Ce navigateur joue le son sur la sortie du système : changez-la dans les réglages de l&apos;ordinateur.
                            </p>
                        )}
                    </div>
                </div>

                <div className="space-y-3">
                    <div className="flex items-center justify-between">
                        <Label id="audio-volume-label">Volume de la personne</Label>
                        <span className="text-sm tabular-nums text-muted-foreground">{Math.round(prefs.outputVolume * 100)} %</span>
                    </div>
                    <Slider aria-labelledby="audio-volume-label" min={0} max={100} step={5}
                            value={[Math.round(prefs.outputVolume * 100)]}
                            onValueChange={([v]) => update({outputVolume: v / 100})}/>
                </div>

                <div className="flex flex-col gap-3 rounded-md border p-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <Button size="sm" variant={testing ? "secondary" : "outline"} onClick={testing ? stopTest : startTest}>
                            {testing ? <MicOff aria-hidden/> : <Mic aria-hidden/>}
                            {testing ? "Arrêter le test du micro" : "Tester le micro"}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => playTestSound(prefs).catch(() =>
                            toast.error("Le son de test n'a pas pu être joué."))}>
                            <Volume2 aria-hidden/> Jouer un son de test
                        </Button>
                    </div>
                    <div className="space-y-1">
                        <div className="h-2 overflow-hidden rounded-full bg-muted" role="meter" aria-label="Niveau du micro"
                             aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
                            <div className="h-full rounded-full bg-primary transition-[width] duration-75"
                                 style={{width: `${Math.round(level * 100)}%`}}/>
                        </div>
                        <p className="text-xs text-muted-foreground">
                            {testing ? "Parlez : la barre doit bouger avec votre voix. Rien n'est envoyé." : "Le test reste sur cet appareil."}
                        </p>
                    </div>
                </div>

                <div className="divide-y rounded-md border">
                    {PROCESSING.map(p => (
                        <div key={p.key} className="flex items-center justify-between gap-4 p-3">
                            <div className="space-y-0.5">
                                <Label htmlFor={`audio-${p.key}`}>{p.label}</Label>
                                <p id={`audio-${p.key}-help`} className="text-xs text-muted-foreground">{p.help}</p>
                            </div>
                            <Switch id={`audio-${p.key}`} aria-describedby={`audio-${p.key}-help`} checked={prefs[p.key]}
                                    onCheckedChange={on => {
                                        update({[p.key]: on});
                                        if (testing) stopTest();
                                    }}/>
                        </div>
                    ))}
                </div>

                <Button variant="ghost" size="sm" onClick={() => {
                    stopTest();
                    // The devices and processing; the microphone mode has its own card
                    const {muteOnJoin, pushToTalk, pushToTalkCode, pushToTalkLabel} = prefs;
                    update({...DEFAULT_AUDIO_PREFS, muteOnJoin, pushToTalk, pushToTalkCode, pushToTalkLabel});
                }}>
                    Rétablir les réglages par défaut
                </Button>
            </CardContent>
        </Card>
    );
}
