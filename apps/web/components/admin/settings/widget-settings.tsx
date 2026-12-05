"use client";

import {useState} from "react";
import {toast} from "sonner";
import {Loader2} from "lucide-react";
import {Card, CardContent, CardDescription, CardHeader, CardTitle, Label, Switch} from "@/components/ui";
import {saveSetting} from "./save-setting";

export function WidgetSettings({initialEnabled}: {initialEnabled: boolean}) {
    const [enabled, setEnabled] = useState(initialEnabled);
    const [saving, setSaving] = useState(false);

    const toggle = async (checked: boolean) => {
        setSaving(true);
        try {
            await saveSetting("widget_enabled", checked ? "true" : "false");
            setEnabled(checked);
            toast.success(checked ? "Widget activé" : "Widget désactivé");
        } catch {
            toast.error("Erreur lors de la mise à jour");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle>Widget d&apos;écoute</CardTitle>
                <CardDescription>La fenêtre de discussion par laquelle le public ouvre une écoute depuis le site.</CardDescription>
            </CardHeader>
            <CardContent>
                <div className="flex items-start justify-between gap-4 rounded-lg border p-4">
                    <div className="grid gap-1">
                        <Label htmlFor="widget_enabled">Widget activé</Label>
                        <p className="text-sm text-muted-foreground">
                            Désactivé, le widget disparaît du site et plus aucune écoute ne peut être ouverte ni
                            poursuivie depuis le site, même celles en cours.
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        {saving && <Loader2 className="size-4 animate-spin" aria-hidden/>}
                        <Switch id="widget_enabled" checked={enabled} onCheckedChange={toggle} disabled={saving}/>
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}
