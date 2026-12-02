"use client";

import {useEffect, useId, useState} from "react";
import {Loader2} from "lucide-react";
import {toast} from "sonner";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Switch} from "@/components/ui/switch";
import {Label} from "@/components/ui/label";
import {Input} from "@/components/ui/input";
import {Button} from "@/components/ui/button";
import {apiFetch} from "@/lib/api";

type Bridge = {enabled: boolean; channelId: string | null; webhookSet: boolean; active: boolean};

/**
 * Administration > Paramètres: the "Chat bénévoles" bridged with a Discord channel. Messages
 * written on Discord appear in Solar (read by the bot), those written in Solar are posted on
 * Discord through a webhook. Only pseudos cross over, never full names.
 */
export function VolunteersBridgeSettings() {
    const id = useId();
    const [bridge, setBridge] = useState<Bridge | null>(null);
    const [enabled, setEnabled] = useState(false);
    const [channelId, setChannelId] = useState("");
    const [webhookUrl, setWebhookUrl] = useState("");
    const [saving, setSaving] = useState(false);

    const apply = (b: Bridge) => {
        setBridge(b);
        setEnabled(b.enabled);
        setChannelId(b.channelId ?? "");
        setWebhookUrl("");
    };

    useEffect(() => {
        void apiFetch("/v1/admin/volunteers-bridge").then(apply, () => undefined);
    }, []);

    const save = async () => {
        setSaving(true);
        try {
            const res = await apiFetch("/v1/admin/volunteers-bridge", {
                method: "PUT",
                body: JSON.stringify({enabled, channelId: channelId.trim(), ...(webhookUrl.trim() ? {webhookUrl: webhookUrl.trim()} : {})}),
            });
            apply(res);
            toast.success(res.active ? "Chat bénévoles relié à Discord" : "Réglages enregistrés");
        } catch (e) {
            const message = (e as Error).message || "";
            toast.error(/incomplete/.test(message)
                ? "Renseignez le salon et le webhook pour activer la liaison."
                : /invalid/.test(message) ? "Identifiant de salon ou adresse de webhook invalide." : "Les réglages n'ont pas pu être enregistrés.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle>Chat bénévoles ↔ Discord</CardTitle>
                <CardDescription>
                    Relie le « Chat bénévoles » de Solar à un salon du serveur Discord : un bénévole sur Discord et un
                    autre sur Solar discutent en direct. Les messages écrits sur Discord par un compte associé à Solar
                    apparaissent sous ce membre ; les autres gardent leur nom et leur photo Discord. Seuls les pseudos
                    passent sur Discord, jamais les noms complets.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
                    <Label htmlFor={`${id}-on`}>Relier le chat bénévoles à Discord</Label>
                    <Switch id={`${id}-on`} checked={enabled} onCheckedChange={setEnabled} disabled={!bridge}/>
                </div>
                <div className="space-y-2">
                    <Label htmlFor={`${id}-channel`}>Identifiant du salon Discord</Label>
                    <Input id={`${id}-channel`} inputMode="numeric" placeholder="123456789012345678" value={channelId}
                           onChange={e => setChannelId(e.target.value)}/>
                    <p className="text-xs text-muted-foreground">
                        Clic droit sur le salon dans Discord, « Copier l&apos;identifiant du salon » (mode développeur activé).
                    </p>
                </div>
                <div className="space-y-2">
                    <Label htmlFor={`${id}-webhook`}>Adresse du webhook de ce salon</Label>
                    <Input id={`${id}-webhook`} type="password" autoComplete="off" value={webhookUrl}
                           placeholder={bridge?.webhookSet ? "Enregistrée : laissez vide pour la garder" : "https://discord.com/api/webhooks/…"}
                           onChange={e => setWebhookUrl(e.target.value)}/>
                    <p className="text-xs text-muted-foreground">
                        Paramètres du salon &gt; Intégrations &gt; Webhooks &gt; Nouveau webhook, puis « Copier l&apos;URL du webhook ».
                        Pour lire le salon, le bot a aussi besoin de l&apos;option « Message Content Intent », à activer dans le
                        portail développeur de Discord (onglet Bot).
                    </p>
                </div>
                <div className="flex items-center gap-3">
                    <Button type="button" onClick={() => void save()} disabled={saving || !bridge}>
                        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden/>}
                        Enregistrer
                    </Button>
                    {bridge && (
                        <span className="text-sm text-muted-foreground">
                            {bridge.active ? "Liaison active" : "Liaison inactive"}
                        </span>
                    )}
                </div>
            </CardContent>
        </Card>
    );
}
