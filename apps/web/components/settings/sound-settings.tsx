"use client";

import {useCallback, useEffect, useState, useSyncExternalStore} from "react";
import {Play, Volume2, VolumeX} from "lucide-react";
import {toast} from "sonner";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Button, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch} from "@/components/ui";
import {Slider} from "@/components/ui/slider";
import {canChooseOutput} from "@/lib/audio-prefs";
import {cn} from "@/lib/utils";
import {
    DEFAULT_SOUND_PREFS,
    playCue,
    readSoundPrefs,
    SOUND_EVENTS,
    type SoundEvent,
    type SoundId,
    type SoundPrefs,
    SOUNDS,
    soundOutput,
    updateSoundPrefs,
} from "@/lib/sounds";

/** Radix's Select has no empty value: this one stands for "the system's output". */
const SYSTEM = "__system";
const CALLS = "calls";

const useMounted = () => useSyncExternalStore(() => () => undefined, () => true, () => false);

export function SoundSettings() {
    return useMounted() ? <InnerSoundSettings/> : null;
}

/** The app's sounds on this device: on or off, volume, output, and a sound per event. */
function InnerSoundSettings() {
    const [prefs, setPrefs] = useState<SoundPrefs>(readSoundPrefs);
    const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
    const update = (patch: Partial<SoundPrefs>) => setPrefs(updateSoundPrefs(patch));
    const setEvent = (id: SoundEvent, patch: Partial<SoundPrefs["events"][SoundEvent]>) =>
        update({events: {...prefs.events, [id]: {...prefs.events[id], ...patch}}});

    const listOutputs = useCallback(async () => {
        if (!navigator.mediaDevices?.enumerateDevices) return;
        const all = await navigator.mediaDevices.enumerateDevices();
        setOutputs(all.filter(d => d.kind === "audiooutput" && d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications"));
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the browser's device list once shown
        void listOutputs();
        navigator.mediaDevices?.addEventListener?.("devicechange", listOutputs);
        return () => navigator.mediaDevices?.removeEventListener?.("devicechange", listOutputs);
    }, [listOutputs]);

    const preview = async (sound: SoundId) => {
        // A test plays even with the sounds turned off: it is how one chooses
        const played = await playCue(sound, prefs.volume || 0.5, soundOutput(prefs));
        if (!played) toast.error("Le son n'a pas pu être joué", {description: "Cliquez dans la page, puis réessayez."});
    };

    const groups = [...new Set(SOUND_EVENTS.map(e => e.group))];
    const outputChoice = canChooseOutput();

    return (
        <>
            <Card>
                <CardHeader>
                    <CardTitle>Sons de Solar</CardTitle>
                    <CardDescription>
                        Une écoute qui arrive, un message, une permanence qui commence… Ces choix valent pour cet appareil.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                    <div className="flex items-center justify-between gap-4 rounded-md border p-3">
                        <div className="space-y-0.5">
                            <Label htmlFor="sounds-enabled">Activer les sons</Label>
                            <p id="sounds-enabled-help" className="text-xs text-muted-foreground">Coupe tous les sons d&apos;un coup, sans perdre vos choix.</p>
                        </div>
                        <Switch id="sounds-enabled" aria-describedby="sounds-enabled-help" checked={prefs.enabled}
                                onCheckedChange={enabled => update({enabled})}/>
                    </div>

                    <div className={cn("space-y-6", !prefs.enabled && "opacity-60")}>
                        <div className="space-y-3">
                            <div className="flex items-center justify-between">
                                <Label id="sounds-volume-label">Volume</Label>
                                <span className="text-sm tabular-nums text-muted-foreground">{Math.round(prefs.volume * 100)} %</span>
                            </div>
                            <div className="flex items-center gap-3">
                                <VolumeX className="size-4 shrink-0 text-muted-foreground" aria-hidden/>
                                <Slider aria-labelledby="sounds-volume-label" min={0} max={100} step={5}
                                        value={[Math.round(prefs.volume * 100)]}
                                        onValueChange={([v]) => update({volume: v / 100})}
                                        onValueCommit={() => void preview("chime")}/>
                                <Volume2 className="size-4 shrink-0 text-muted-foreground" aria-hidden/>
                            </div>
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="sounds-output">Sortie</Label>
                            <Select value={prefs.outputDeviceId || SYSTEM} disabled={!outputChoice}
                                    onValueChange={v => update({outputDeviceId: v === SYSTEM ? "" : v})}>
                                <SelectTrigger id="sounds-output" className="w-full sm:w-96"><SelectValue/></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={SYSTEM}>Sortie par défaut du système</SelectItem>
                                    <SelectItem value={CALLS}>La même que pour les appels</SelectItem>
                                    {outputs.map((d, i) => (
                                        <SelectItem key={d.deviceId} value={d.deviceId}>{d.label || `Sortie ${i + 1}`}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <p className="text-xs text-muted-foreground">
                                {outputChoice
                                    ? "Par exemple les haut-parleurs pour les sons, et le casque pour les appels."
                                    : "Ce navigateur joue les sons sur la sortie du système."}
                            </p>
                        </div>
                    </div>
                </CardContent>
            </Card>

            <Card className={cn(!prefs.enabled && "opacity-60")}>
                <CardHeader>
                    <CardTitle>Événements</CardTitle>
                    <CardDescription>Un son pour chaque événement, ou aucun. Le bouton lecture fait écouter le son choisi.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                    {groups.map(group => (
                        <section key={group} className="space-y-2">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{group}</h3>
                            <div className="divide-y rounded-md border">
                                {SOUND_EVENTS.filter(e => e.group === group).map(e => {
                                    const choice = prefs.events[e.id];
                                    return (
                                        <div key={e.id} className="space-y-3 p-3">
                                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                                <div className="min-w-0 space-y-0.5">
                                                    <Label htmlFor={`sound-${e.id}`}>{e.label}</Label>
                                                    <p id={`sound-${e.id}-help`} className="text-xs text-muted-foreground">{e.help}</p>
                                                </div>
                                                <div className="flex shrink-0 items-center gap-2">
                                                    <Select value={choice.sound} disabled={!choice.enabled}
                                                            onValueChange={v => {
                                                                setEvent(e.id, {sound: v as SoundId});
                                                                void preview(v as SoundId);
                                                            }}>
                                                        <SelectTrigger aria-label={`Son : ${e.label}`} className="w-36"><SelectValue/></SelectTrigger>
                                                        <SelectContent>
                                                            {(Object.keys(SOUNDS) as SoundId[]).map(id => (
                                                                <SelectItem key={id} value={id}>{SOUNDS[id].label}</SelectItem>
                                                            ))}
                                                        </SelectContent>
                                                    </Select>
                                                    <Button type="button" variant="ghost" size="icon" aria-label={`Écouter : ${e.label}`}
                                                            title="Écouter" onClick={() => void preview(choice.sound)}>
                                                        <Play className="size-4" aria-hidden/>
                                                    </Button>
                                                    <Switch id={`sound-${e.id}`} aria-describedby={`sound-${e.id}-help`} checked={choice.enabled}
                                                            onCheckedChange={enabled => setEvent(e.id, {enabled})}/>
                                                </div>
                                            </div>
                                            {e.id === "ticketOpened" && (
                                                <div className="flex items-center justify-between gap-4 rounded-md bg-muted/50 px-3 py-2">
                                                    <Label htmlFor="sound-repeat" className="font-normal">
                                                        Répéter toutes les 15 secondes tant que personne ne l&apos;a prise (3 minutes au plus)
                                                    </Label>
                                                    <Switch id="sound-repeat" checked={prefs.repeatTicketOpened} disabled={!choice.enabled}
                                                            onCheckedChange={repeatTicketOpened => update({repeatTicketOpened})}/>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </section>
                    ))}

                    <Button variant="ghost" size="sm" onClick={() => update(DEFAULT_SOUND_PREFS)}>
                        Rétablir les sons par défaut
                    </Button>
                </CardContent>
            </Card>
        </>
    );
}
