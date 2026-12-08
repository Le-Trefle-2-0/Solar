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

export type SyncField = "name" | "image" | "banner";

export type SyncState = {
    linked: boolean;
    available: boolean;
    enabled: boolean;
    /** Which fields follow Discord (false: set by hand, until resynced) */
    fields: Record<SyncField, boolean>;
    syncedAt: number | null;
    error: string | null;
    /** After a resync: imported at once (false: at the next update, a sync having just run) */
    synced?: boolean;
};

const FIELDS: {field: SyncField; label: string; own: string}[] = [
    {field: "name", label: "Pseudo", own: "Personnalisé : modifié dans Solar"},
    {field: "image", label: "Photo", own: "Personnalisée : choisie dans Solar"},
    {field: "banner", label: "Bannière", own: "Gardée telle quelle"},
];

/**
 * Paramètres > Profil: the pseudo, photo and banner follow the linked Discord account, read with
 * the member's own Discord sign-in (or the association's bot). Discord is only read: the full name
 * and the membership details stay in Solar and are never sent there. Each field can be set by hand
 * meanwhile (it then stops following Discord) and resynced from here.
 */
export function DiscordProfileSync({linked, onStateChange, refreshKey = 0}: {
    linked: boolean;
    onStateChange?: (state: SyncState) => void;
    /** Changed after the profile was saved: the fields' state is read again */
    refreshKey?: number;
}) {
    const id = useId();
    const router = useRouter();
    const [state, setState] = useState<SyncState | null>(null);
    const [busy, setBusy] = useState(false);

    const apply = useCallback((next: SyncState) => {
        setState(next);
        onStateChange?.(next);
    }, [onStateChange]);

    useEffect(() => {
        void apiFetch("/v1/profile/discord-sync").then(apply, () => undefined);
    }, [apply, linked, refreshKey]);

    const run = async (request: () => Promise<SyncState>, done: string | ((next: SyncState) => string)) => {
        setBusy(true);
        try {
            const next = await request();
            apply(next);
            if (next.error) toast.error(next.error);
            else toast.success(typeof done === "string" ? done : done(next));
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
    const setField = (field: SyncField, follow: boolean, label: string) => run(
        () => apiFetch("/v1/profile/discord-sync/fields", {method: "PUT", body: JSON.stringify({[field]: follow})}),
        next => !follow ? `${label} : ne suit plus Discord`
            : next.synced === false ? `${label} : suivra Discord à la prochaine mise à jour, dans quelques minutes`
                : `${label} : suit de nouveau Discord`,
    );

    const unavailable = !linked ? "Associez d'abord votre compte Discord (Comptes associés, plus bas)."
        : state && !state.available ? "Dissociez puis associez à nouveau votre compte Discord pour que Solar puisse lire votre profil."
            : null;

    return (
        <Card>
            <CardHeader>
                <CardTitle>Synchroniser avec Discord</CardTitle>
                <CardDescription>
                    Votre pseudo, votre photo et votre bannière suivent votre profil Discord (celui du serveur de
                    l&apos;association quand vous en avez un) : un changement sur Discord arrive dans Solar en quelques
                    minutes. Vous pouvez personnaliser l&apos;un d&apos;eux ici : il ne suit alors plus Discord, jusqu&apos;à ce
                    que vous le resynchronisiez. Solar lit seulement Discord : votre nom complet et vos informations
                    d&apos;adhésion restent dans Solar et ne sont jamais envoyés à Discord.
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
                {state?.enabled && (
                    <ul className="divide-y rounded-lg border" aria-label="Champs synchronisés">
                        {FIELDS.map(({field, label, own}) => {
                            const follows = state.fields?.[field] ?? true;
                            return (
                                <li key={field} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                                    <div className="min-w-0">
                                        <p className="text-sm font-medium">{label}</p>
                                        <p className="text-xs text-muted-foreground">{follows ? "Suit Discord" : own}</p>
                                    </div>
                                    {!follows ? (
                                        <Button type="button" variant="outline" size="sm" className="gap-2" disabled={busy}
                                                onClick={() => void setField(field, true, label)}>
                                            <RefreshCw className="h-4 w-4" aria-hidden/>
                                            Resynchroniser
                                        </Button>
                                    ) : field === "banner" && (
                                        // The banner is not edited in Solar: it can only be kept as it is
                                        <Button type="button" variant="ghost" size="sm" disabled={busy}
                                                onClick={() => void setField(field, false, label)}>
                                            Ne plus synchroniser
                                        </Button>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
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
