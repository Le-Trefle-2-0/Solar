"use client";

import {useState} from "react";
import {Eraser} from "lucide-react";
import {toast} from "sonner";
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    Button,
} from "@/components/ui";
import {usePermissions} from "@/hooks/use-permissions";
import {apiFetch} from "@/lib/api";
import {purgeWarning} from "@/lib/channel-purge";

type Preview = { count: number; upTo: number | null; kind: "public" | "volunteers" | "permanence" };

/**
 * Empties a chat channel open to every member (#330), for those holding messages.purge_channel:
 * first how many messages, then a confirmation that it cannot be undone. Those who have the
 * channel open see it emptied at once (the "channelPurged" event).
 */
export function PurgeChannelButton({channelId}: { channelId: string }) {
    const {can} = usePermissions();
    const [preview, setPreview] = useState<Preview | null>(null);
    const [loading, setLoading] = useState(false);
    const [deleting, setDeleting] = useState(false);

    if (!can("messages.purge_channel")) return null;

    async function open() {
        setLoading(true);
        try {
            const res = await apiFetch(`/v1/channel/${encodeURIComponent(channelId)}/purge`);
            setPreview({count: res.count ?? 0, upTo: res.upTo ?? null, kind: res.kind});
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "Impossible de compter les messages de ce salon.");
        } finally {
            setLoading(false);
        }
    }

    async function purge() {
        if (!preview?.upTo) return;
        setDeleting(true);
        try {
            const res = await apiFetch(`/v1/channel/${encodeURIComponent(channelId)}/purge`, {
                method: "POST",
                body: JSON.stringify({upTo: preview.upTo}),
            });
            const n = res.deleted ?? preview.count;
            toast.success(`${n} message${n > 1 ? "s" : ""} supprimé${n > 1 ? "s" : ""}`);
            setPreview(null);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "La suppression n'a pas abouti.");
        } finally {
            setDeleting(false);
        }
    }

    return (
        <>
            <Button variant="outline" size="icon" aria-label="Supprimer tous les messages du salon"
                    title="Supprimer tous les messages du salon" disabled={loading} onClick={open}>
                <Eraser aria-hidden/>
            </Button>
            <AlertDialog open={!!preview} onOpenChange={next => { if (!next && !deleting) setPreview(null); }}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {preview?.count ? "Supprimer tous les messages de ce salon ?" : "Ce salon est déjà vide"}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {preview && purgeWarning(preview.count, preview.kind)}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={deleting}>{preview?.count ? "Annuler" : "Fermer"}</AlertDialogCancel>
                        {!!preview?.count && (
                            <Button className="bg-red-600 text-white hover:bg-red-700" disabled={deleting} onClick={purge}>
                                {deleting ? "Suppression…" : `Supprimer ${preview.count} message${preview.count > 1 ? "s" : ""}`}
                            </Button>
                        )}
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
