"use client";

import {useState} from "react";
import {toast} from "sonner";
import {Loader2} from "lucide-react";
import {Button, Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui";
import {Input} from "@/components/ui/input";
import {saveSetting} from "@/components/admin/settings/save-setting";
import {MAX_RECEPTION_CUTOFF as MAX_MINUTES} from "@/lib/reception-cutoff";

/**
 * New écoutes stop on their own a while before the end of each permanence (20:00–23:00 planned:
 * none after 22:45 with 15 minutes), so the last one still has time. Écoutes in progress go on.
 */
export function ReceptionCutoffSettings({initial}: { initial: number }) {
    const [value, setValue] = useState(String(initial));
    const [saved, setSaved] = useState(initial);
    const [saving, setSaving] = useState(false);
    const minutes = Number(value);
    const valid = /^\d{1,3}$/.test(value) && minutes <= MAX_MINUTES;
    const example = new Date(2000, 0, 1, 23, 0 - (valid ? minutes : saved));
    const at = example.toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit"});

    const save = async () => {
        if (!valid) return;
        setSaving(true);
        try {
            await saveSetting("reception_cutoff_minutes", String(minutes));
            setSaved(minutes);
            toast.success(minutes ? `Nouvelles écoutes arrêtées ${minutes} min avant la fin` : "Nouvelles écoutes jusqu'à la fin de la permanence");
        } catch {
            toast.error("Erreur lors de l'enregistrement");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle>Fin des nouvelles écoutes</CardTitle>
                <CardDescription>
                    Avant la fin de chaque permanence, plus personne ne peut ouvrir d&apos;écoute (site, Discord), pour
                    laisser à une écoute arrivée au dernier moment le temps d&apos;être menée. Les écoutes en cours
                    continuent. Sur Discord, le message d&apos;information s&apos;affiche jusqu&apos;à la fin. 0 : jusqu&apos;à la
                    fin.
                </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-end gap-3">
                <label className="grid gap-1.5 text-sm">
                    <span className="font-medium">Minutes avant la fin</span>
                    <Input type="number" inputMode="numeric" min={0} max={MAX_MINUTES} step={1} className="w-28"
                           value={value} onChange={(e) => setValue(e.target.value)} disabled={saving} aria-invalid={!valid}/>
                </label>
                <p className="flex-1 pb-2 text-sm text-muted-foreground">
                    {!valid
                        ? `Un nombre de minutes entre 0 et ${MAX_MINUTES}.`
                        : minutes === 0
                            ? "Les écoutes s'ouvrent jusqu'à la fin de la permanence."
                            : `Pour une permanence de 20:00 à 23:00 : plus de nouvelle écoute à partir de ${at}.`}
                </p>
                <Button size="sm" onClick={() => void save()} disabled={saving || !valid || minutes === saved}>
                    {saving && <Loader2 className="animate-spin" aria-hidden/>} Enregistrer
                </Button>
            </CardContent>
        </Card>
    );
}
