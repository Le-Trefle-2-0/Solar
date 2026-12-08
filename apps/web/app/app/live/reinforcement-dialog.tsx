"use client";

import * as React from "react";
import {Megaphone, Phone} from "lucide-react";
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {Button} from "@/components/ui/button";

export type ReinforcementKind = "classic" | "voice";

/**
 * Asks which reinforcement to call: « Renfort classique » (every volunteer who may take écoutes)
 * or « Renfort vocal » (only those who may take voice écoutes and said they are available for one).
 * `await ask(summary)` resolves to the kind, or null when cancelled. Render `dialog` once.
 */
export function useReinforcementChoice(): [(summary: string) => Promise<ReinforcementKind | null>, React.ReactNode] {
    const [request, setRequest] = React.useState<{summary: string; resolve: (kind: ReinforcementKind | null) => void} | null>(null);

    const ask = React.useCallback((summary: string) =>
        new Promise<ReinforcementKind | null>(resolve => setRequest({summary, resolve})), []);

    const answer = (kind: ReinforcementKind | null) => {
        request?.resolve(kind);
        setRequest(null);
    };

    const dialog = (
        <AlertDialog open={!!request} onOpenChange={open => { if (!open) answer(null); }}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>Appeler du renfort ?</AlertDialogTitle>
                    <AlertDialogDescription>
                        {request?.summary} Les bénévoles qui ne sont pas à la permanence recevront une notification sur leur
                        téléphone leur demandant de la rejoindre.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <div className="grid gap-2 text-sm">
                    <Button variant="outline" className="h-auto justify-start whitespace-normal py-3 text-left" onClick={() => answer("classic")}>
                        <Megaphone aria-hidden className="shrink-0"/>
                        <span>
                            <span className="block font-medium">Renfort classique</span>
                            <span className="block text-muted-foreground">Tous les bénévoles qui peuvent prendre des écoutes.</span>
                        </span>
                    </Button>
                    <Button variant="outline" className="h-auto justify-start whitespace-normal py-3 text-left" onClick={() => answer("voice")}>
                        <Phone aria-hidden className="shrink-0"/>
                        <span>
                            <span className="block font-medium">Renfort vocal</span>
                            <span className="block text-muted-foreground">
                                Seulement les bénévoles qui peuvent prendre des écoutes vocales et se sont dits disponibles pour un renfort vocal.
                            </span>
                        </span>
                    </Button>
                </div>
                <AlertDialogFooter>
                    <AlertDialogCancel onClick={() => answer(null)}>Annuler</AlertDialogCancel>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );

    return [ask, dialog];
}
