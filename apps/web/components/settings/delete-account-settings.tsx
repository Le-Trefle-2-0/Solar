"use client";

import {useState} from "react";
import {toast} from "sonner";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {
    AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {deleteOwnAccountAction} from "@/app/actions/users";
import {clearJwtCache} from "@/lib/api";
import {closeSocket} from "@/lib/socket";

const WORD = "SUPPRIMER";

/**
 * Paramètres › Sécurité: the member closes their own account (as in the app, Paramètres ›
 * Supprimer mon compte), with what goes and what stays, and the word to type.
 */
export function DeleteAccountSettings() {
    const [open, setOpen] = useState(false);
    const [word, setWord] = useState("");
    const [pending, setPending] = useState(false);
    const ready = word.trim().toUpperCase() === WORD;

    const remove = async () => {
        setPending(true);
        const result = await deleteOwnAccountAction(word).catch(() => ({error: "La suppression a échoué. Réessayez."}));
        if (result.error) {
            setPending(false);
            toast.error(result.error);
            return;
        }
        // The server already closed every session: only what this browser keeps is left
        clearJwtCache();
        closeSocket();
        window.location.assign("/?compte-supprime=1");
    };

    return (
        <Card className="border-destructive/40">
            <CardHeader>
                <CardTitle>Supprimer mon compte</CardTitle>
                <CardDescription>
                    Ferme votre accès à Solar tout de suite, sur tous vos appareils, et efface vos données personnelles.
                </CardDescription>
            </CardHeader>
            <CardContent>
                <Button variant="destructive" onClick={() => { setWord(""); setOpen(true); }}>Supprimer mon compte…</Button>
            </CardContent>

            <AlertDialog open={open} onOpenChange={v => !pending && setOpen(v)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Supprimer votre compte ?</AlertDialogTitle>
                        <AlertDialogDescription asChild>
                            <div className="space-y-3 text-sm text-muted-foreground">
                                <p>
                                    <strong className="text-foreground">Effacés :</strong> votre nom, vos coordonnées, votre photo, votre pièce
                                    d&apos;identité et votre extrait de casier judiciaire, vos connexions, appareils et inscriptions aux
                                    permanences à venir.
                                </p>
                                <p>
                                    <strong className="text-foreground">Gardés :</strong> le registre des anciens bénévoles et les documents
                                    signés, 5 ans, comme l&apos;association y est tenue ; vos messages dans les écoutes, sous le nom
                                    « Compte supprimé ».
                                </p>
                                <p>Cela ne peut pas être annulé.</p>
                            </div>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <div className="space-y-2">
                        <Label htmlFor="delete-account-word">Pour confirmer, tapez {WORD}</Label>
                        <Input id="delete-account-word" value={word} onChange={e => setWord(e.target.value)} autoComplete="off" disabled={pending}/>
                    </div>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={pending}>Annuler</AlertDialogCancel>
                        <Button variant="destructive" disabled={!ready || pending} onClick={() => void remove()}>
                            {pending ? "Suppression…" : "Supprimer définitivement"}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Card>
    );
}
