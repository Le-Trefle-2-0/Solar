"use client";

import {useState} from "react";
import {toast} from "sonner";
import {Loader2} from "lucide-react";
import {Button, Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui";
import {Textarea} from "@/components/ui/textarea";
import {saveSetting} from "@/components/admin/settings/save-setting";

/** Same text and limit as the API (apps/api/src/lib/receptionNotice.ts). */
export const DEFAULT_RECEPTION_NOTICE = "⏸️ | La permanence ne prend plus de nouvelles écoutes pour le moment. "
    + "Guides et modérateurs, merci de ne pas y orienter de nouvelles personnes d'ici là.";
const MAX = 1500;

/**
 * The information message the bot shows on Discord, in place of the « Ouvrir une écoute » button,
 * while the permanence's managers pause new écoutes or after they close it before its planned end:
 * guides and moderators then stop sending people to the permanence.
 */
export function ReceptionNoticeSettings({initial}: { initial: string | null }) {
    const [text, setText] = useState(initial?.trim() || DEFAULT_RECEPTION_NOTICE);
    const [saved, setSaved] = useState(text);
    const [saving, setSaving] = useState(false);
    const trimmed = text.trim();

    const save = async () => {
        setSaving(true);
        try {
            // Empty: the default text again
            await saveSetting("reception_notice", trimmed === DEFAULT_RECEPTION_NOTICE ? "" : trimmed);
            const shown = trimmed || DEFAULT_RECEPTION_NOTICE;
            setText(shown);
            setSaved(shown);
            toast.success("Message d'information enregistré");
        } catch {
            toast.error("Erreur lors de l'enregistrement");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle>Message quand les écoutes sont suspendues</CardTitle>
                <CardDescription>
                    Affiché par le bot dans le salon du bouton « Ouvrir une écoute », à la place du bouton, quand le
                    référent suspend les nouvelles écoutes depuis le suivi de permanence, ou ferme la permanence avant
                    l&apos;heure prévue (suivi alors de l&apos;heure de la prochaine permanence). Il prévient les guides et
                    les modérateurs de ne plus orienter personne vers la permanence. Le lien vers le salon d&apos;aide
                    est ajouté à la fin.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
                <Textarea
                    aria-label="Message d'information affiché sur Discord"
                    rows={4}
                    maxLength={MAX}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    disabled={saving}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground tabular-nums">{trimmed.length} / {MAX}</span>
                    <div className="flex gap-2">
                        {trimmed !== DEFAULT_RECEPTION_NOTICE && (
                            <Button variant="ghost" size="sm" onClick={() => setText(DEFAULT_RECEPTION_NOTICE)} disabled={saving}>
                                Texte par défaut
                            </Button>
                        )}
                        <Button size="sm" onClick={() => void save()} disabled={saving || trimmed === saved.trim()}>
                            {saving && <Loader2 className="animate-spin" aria-hidden/>} Enregistrer
                        </Button>
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}
