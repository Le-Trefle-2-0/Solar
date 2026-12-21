"use client";

import {useEffect, useState} from "react";
import Link from "next/link";
import {CheckCircle2, Sparkles} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {markWhatsNewSeenAction, type WhatsNew as WhatsNewData, whatsNewAction} from "@/app/actions/whats-new";
import {ChangelogMarkdown} from "./changelog-markdown";

/**
 * After an update, once per member: what is new in this version (changelog/<version>.md), and the
 * problems they reported that it fixes. Waits for the welcome tour, the documents and agreements
 * to be done (`held`). All the versions: /app/nouveautes.
 */
export function WhatsNew({held}: {held: boolean}) {
    const [data, setData] = useState<WhatsNewData | null>(null);
    const [open, setOpen] = useState(false);

    useEffect(() => {
        if (held) return;
        let gone = false;
        whatsNewAction()
            .then(result => {
                if (gone || !result) return;
                setData(result);
                setOpen(true);
            })
            .catch(() => undefined);
        return () => {
            gone = true;
        };
    }, [held]);

    if (!data) return null;

    const close = () => {
        setOpen(false);
        void markWhatsNewSeenAction(data.current).catch(() => undefined);
    };
    const several = data.versions.length > 1;

    return (
        <Dialog open={open} onOpenChange={o => !o && close()}>
            <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-lg">
                <DialogHeader>
                    <span className="mb-1 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <Sparkles className="size-5" aria-hidden/>
                    </span>
                    <DialogTitle>Quoi de neuf dans Solar {data.current} ?</DialogTitle>
                    <DialogDescription>
                        {several ? "Solar a été mis à jour depuis votre dernière visite." : "Solar vient d'être mis à jour."}
                    </DialogDescription>
                </DialogHeader>
                <div className="-mx-6 min-h-0 flex-1 space-y-5 overflow-y-auto px-6">
                    {data.fixed.length > 0 && (
                        <section aria-labelledby="whats-new-fixed" className="space-y-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3">
                            <h3 id="whats-new-fixed" className="flex items-center gap-2 text-sm font-semibold">
                                <CheckCircle2 className="size-4 text-emerald-600" aria-hidden/>
                                {data.fixed.length > 1 ? "Vos signalements corrigés" : "Votre signalement est corrigé"}
                            </h3>
                            <ul className="space-y-1 text-sm">
                                {data.fixed.map(r => <li key={r.id} className="text-muted-foreground">« {r.excerpt} »</li>)}
                            </ul>
                            <p className="text-xs text-muted-foreground">{data.fixed.length > 1 ? "Merci de les avoir signalés !" : "Merci de l'avoir signalé !"}</p>
                        </section>
                    )}
                    {data.versions.map(v => (
                        <section key={v.version} aria-label={`Solar ${v.version}`} className="space-y-2">
                            {several && <h3 className="text-base font-semibold">Solar {v.version}</h3>}
                            <ChangelogMarkdown markdown={v.markdown}/>
                        </section>
                    ))}
                </div>
                <DialogFooter className="gap-2 sm:justify-between">
                    <Button variant="ghost" asChild>
                        <Link href="/app/feuille-de-route" onClick={close}>Voir la feuille de route</Link>
                    </Button>
                    <Button onClick={close} autoFocus>C&apos;est noté</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
