"use client";

import {useEffect, useState, useSyncExternalStore} from "react";
import {Keyboard} from "lucide-react";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Button, Label, RadioGroup, RadioGroupItem, Switch} from "@/components/ui";
import {type AudioPrefs, isWritingKey, keyLabel, readAudioPrefs, updateAudioPrefs} from "@/lib/audio-prefs";

/** The saved choices only exist in the browser: nothing is drawn by the server. */
const useMounted = () => useSyncExternalStore(() => () => undefined, () => true, () => false);

/** Keys that cannot be the push-to-talk key: they already do something everywhere. */
const RESERVED = new Set(["Escape", "Tab", "Enter", "Backspace", "MetaLeft", "MetaRight"]);

export function VoiceModeSettings() {
    return useMounted() ? <InnerVoiceModeSettings/> : null;
}

/** Voice activity or push-to-talk, the key, and starting calls muted. */
function InnerVoiceModeSettings() {
    const [prefs, setPrefs] = useState<AudioPrefs>(readAudioPrefs);
    const [recording, setRecording] = useState(false);
    const update = (patch: Partial<AudioPrefs>) => setPrefs(updateAudioPrefs(patch));

    // Choosing the key: the next one pressed, Escape to give up
    useEffect(() => {
        if (!recording) return;
        const onKey = (e: KeyboardEvent) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.code === "Escape") return setRecording(false);
            if (RESERVED.has(e.code)) return;
            setPrefs(updateAudioPrefs({pushToTalkCode: e.code, pushToTalkLabel: keyLabel(e)}));
            setRecording(false);
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [recording]);

    return (
        <Card>
            <CardHeader>
                <CardTitle>Micro pendant les appels</CardTitle>
                <CardDescription>Pris en compte tout de suite, même pendant un appel.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
                <fieldset className="space-y-3">
                    <legend className="text-sm font-medium">Mode</legend>
                    <RadioGroup value={prefs.pushToTalk ? "ptt" : "voice"}
                                onValueChange={v => update({pushToTalk: v === "ptt"})} className="gap-2">
                        <label className="flex cursor-pointer items-start gap-3 rounded-md border p-3 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5">
                            <RadioGroupItem value="voice" className="mt-0.5"/>
                            <span className="space-y-0.5">
                                <span className="block text-sm font-medium">Micro ouvert</span>
                                <span className="block text-xs text-muted-foreground">Votre voix passe dès que vous parlez. Le bouton micro le coupe.</span>
                            </span>
                        </label>
                        <label className="flex cursor-pointer items-start gap-3 rounded-md border p-3 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5">
                            <RadioGroupItem value="ptt" className="mt-0.5"/>
                            <span className="space-y-0.5">
                                <span className="block text-sm font-medium">Appuyer pour parler</span>
                                <span className="block text-xs text-muted-foreground">
                                    Le micro ne s&apos;ouvre que tant que vous maintenez une touche : pratique dans une pièce bruyante.
                                </span>
                            </span>
                        </label>
                    </RadioGroup>
                </fieldset>

                {prefs.pushToTalk && (
                    <div className="space-y-2">
                        <Label id="ptt-key-label">Touche pour parler</Label>
                        <div className="flex flex-wrap items-center gap-3">
                            <Button type="button" variant={recording ? "default" : "outline"} aria-labelledby="ptt-key-label"
                                    aria-describedby="ptt-key-help" onClick={() => setRecording(r => !r)}
                                    className="min-w-40 justify-start gap-2 font-mono">
                                <Keyboard className="size-4" aria-hidden/>
                                {recording ? "Appuyez sur une touche…" : prefs.pushToTalkLabel}
                            </Button>
                            {recording && <span className="text-xs text-muted-foreground">Échap pour annuler</span>}
                        </div>
                        <p id="ptt-key-help" className="text-xs text-muted-foreground">
                            Fonctionne quand la fenêtre de Solar est au premier plan.
                            {isWritingKey(prefs.pushToTalkCode)
                                ? " Cette touche écrit dans les champs de texte : elle ne sert pas à parler quand vous écrivez un message."
                                : " Elle fonctionne aussi quand vous écrivez un message, sans rien écrire."}
                        </p>
                    </div>
                )}

                <div className="flex items-center justify-between gap-4 rounded-md border p-3">
                    <div className="space-y-0.5">
                        <Label htmlFor="mute-on-join">Couper le micro en rejoignant un appel</Label>
                        <p id="mute-on-join-help" className="text-xs text-muted-foreground">
                            {prefs.pushToTalk
                                ? "Toujours le cas en mode « Appuyer pour parler »."
                                : "Vous l'ouvrez avec le bouton micro quand vous êtes prêt·e."}
                        </p>
                    </div>
                    <Switch id="mute-on-join" aria-describedby="mute-on-join-help" disabled={prefs.pushToTalk}
                            checked={prefs.pushToTalk || prefs.muteOnJoin} onCheckedChange={on => update({muteOnJoin: on})}/>
                </div>
            </CardContent>
        </Card>
    );
}
