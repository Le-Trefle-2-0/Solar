"use client";

import {useEffect, useState} from "react";
import {toast} from "sonner";
import {Loader2} from "lucide-react";
import {Button, Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui";
import {Textarea} from "@/components/ui/textarea";
import {apiFetch} from "@/lib/api";

/**
 * Quick replies of the mobile app: messages inserted in an écoute in one tap (the wait before
 * someone answers, the emergency numbers…), adjusted before sending. One per line.
 */
export function QuickRepliesSettings() {
    const [text, setText] = useState("");
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        apiFetch("/v1/settings/quick-replies")
            .then((res: {replies?: string[]}) => setText((res.replies ?? []).join("\n")))
            .catch(() => toast.error("Impossible de charger les réponses rapides"))
            .finally(() => setLoading(false));
    }, []);

    const save = async () => {
        const replies = text.split("\n").map(r => r.trim()).filter(Boolean).slice(0, 20);
        setSaving(true);
        try {
            await apiFetch("/v1/admin/settings", {
                method: "POST",
                body: JSON.stringify({key: "quick_replies", value: JSON.stringify(replies)}),
            });
            setText(replies.join("\n"));
            toast.success("Réponses rapides enregistrées");
        } catch {
            toast.error("Erreur lors de l'enregistrement");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle>Réponses rapides</CardTitle>
                <CardDescription>
                    Proposées dans l&apos;application mobile pour écrire en un geste dans une écoute (temps
                    d&apos;attente, numéros d&apos;urgence…), puis ajustées avant l&apos;envoi. Une réponse par
                    ligne, 20 au plus.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
                <Textarea
                    aria-label="Réponses rapides, une par ligne"
                    rows={8}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    disabled={loading || saving}
                />
                <Button onClick={() => void save()} disabled={loading || saving}>
                    {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin"/>} Enregistrer
                </Button>
            </CardContent>
        </Card>
    );
}
