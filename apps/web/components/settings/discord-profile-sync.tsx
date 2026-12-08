"use client";

import {useCallback, useEffect, useId, useState} from "react";
import {useRouter} from "next/navigation";
import {Loader2, RefreshCw} from "lucide-react";
import {toast} from "sonner";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Switch} from "@/components/ui/switch";
import {Label} from "@/components/ui/label";
import {Button} from "@/components/ui/button";
import {apiFetch} from "@/lib/api";

type SyncState = {linked: boolean; available: boolean; enabled: boolean; syncedAt: number | null; error: string | null};

/**
 * Paramètres > Profil: the pseudo, photo and banner follow the linked Discord account, read with
 * the member's own Discord sign-in (or the association's bot). Discord is only read: the full name and the membership details stay in Solar and are never sent there.
 */
export function DiscordProfileSync({linked, onEnabledChange}: {linked: boolean; onEnabledChange?: (enabled: boolean) => void}) {
    const id = useId();
    const router = useRouter();
    const [state, setState] = useState<SyncState | null>(null);
    const [busy, setBusy] = useState(false);

    const apply = useCallback((next: SyncState) => {
        setState(next);
        onEnabledChange?.(next.enabled);
    }, [onEnabledChange]);

    useEffect(() => {
        void apiFetch("/v1/profile/discord-sync").then(apply, () => undefined);
    }, [apply, linked]);

    const run = async (request: () => Promise<SyncState>, done: string) => {
        setBusy(true);
        try {
            const next = await request();
            apply(next);
            if (next.error) toast.error(next.error);
            else toast.success(done);
            router.refresh();
        } catch (e) {
            const message = (e as Error).message;
            toast.error(message === "too_soon"
                ? "Votre profil vient d'être mis à jour depuis Discord : réessayez dans une minute."
                : message || "La synchronisation n'a pas pu être modifiée");
        } finally {
            setBusy(false);
        }
    };

    const toggle = (enabled: boolean) => run(
        () => apiFetch("/v1/profile/discord-sync", {method: "PUT", body: JSON.stringify({enabled})}),
        enabled ? "Profil synchronisé avec Discord" : "Synchronisation arrêtée : votre profil reste tel quel",
    );
    const now = () => run(() => apiFetch("/v1/profile/discord-sync/now", {method: "POST", body: "{}"}), "Profil mis à jour depuis Discord");

    const unavailable = !linked ? "Associez d'abord votre compte Discord (Comptes associés, plus bas)."
        : state && !state.available ? "Dissociez puis associez à nouveau votre compte Discord pour que Solar puisse lire votre profil."
            : null;

    return (
        <Card>
            <CardHeader>
                <CardTitle>Synchroniser avec Discord</CardTitle>
                <CardDescription>
                    Votre pseudo, votre photo et votre bannière suivent votre profil Discord : un changement sur Discord
                    arrive dans Solar en quelques minutes. Solar lit seulement Discord : votre nom complet et vos
                    informations d&apos;adhésion restent dans Solar et ne sont jamais envoyés à Discord.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
                <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
                    <div>
                        <Label htmlFor={`${id}-sync`}>Suivre mon profil Discord</Label>
                        <p id={`${id}-sync-description`} className="text-sm text-muted-foreground">
                            {unavailable ?? (state?.enabled && state.syncedAt
                                ? `Dernière mise à jour : ${new Date(state.syncedAt).toLocaleString("fr-FR", {dateStyle: "short", timeStyle: "short"})}`
                                : "Pseudo, photo et bannière de Discord")}
                        </p>
                    </div>
                    <Switch id={`${id}-sync`} aria-describedby={`${id}-sync-description`}
                            checked={!!state?.enabled} disabled={busy || !state || (!state.enabled && !!unavailable)}
                            onCheckedChange={v => void toggle(v)}/>
                </div>
                {state?.enabled && state.error && <p className="text-sm text-destructive">{state.error}</p>}
                {state?.enabled && (
                    <Button type="button" variant="outline" size="sm" className="gap-2" disabled={busy} onClick={() => void now()}>
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden/> : <RefreshCw className="h-4 w-4" aria-hidden/>}
                        Mettre à jour maintenant
                    </Button>
                )}
            </CardContent>
        </Card>
    );
}
