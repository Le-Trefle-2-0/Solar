"use client";

import {useState} from "react";
import {useRouter} from "next/navigation";
import {ExternalLink, FileSignature, Loader2} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {signAgreementsAction} from "@/app/actions/member-documents";
import type {PendingAgreements} from "@/lib/agreements";
import {errorText} from "@/lib/error-text";

/**
 * Before using Solar: the volunteer reads and signs the association's documents (statutes,
 * internal rules…) and accepts the volunteers' privacy notice. At registration, then whenever one
 * of them changes. Each is opened, ticked, then signed by typing one's full name. Cannot be closed.
 */
export function AgreementsGate({pending, defaultName}: { pending: PendingAgreements; defaultName: string }) {
    const router = useRouter();
    const [checked, setChecked] = useState<Set<string>>(new Set());
    const [name, setName] = useState(defaultName);
    const [busy, setBusy] = useState(false);

    const items = [
        ...pending.documents.map(d => ({key: d.id, title: d.version > 1 ? `${d.title} (version ${d.version})` : d.title, href: `/api/files/${d.fileId}`})),
        ...(pending.privacyVersion ? [{key: "privacy", title: "La notice de confidentialité des bénévoles", href: "/confidentialite/benevoles"}] : []),
    ];
    const allChecked = items.every(i => checked.has(i.key));

    const sign = async () => {
        setBusy(true);
        try {
            const res = await signAgreementsAction({
                documentIds: pending.documents.map(d => d.id),
                privacyVersion: pending.privacyVersion,
                signatureName: name,
            });
            if (res.error) throw new Error(res.error);
            toast.success("Merci, c'est signé");
            router.refresh();
        } catch (e) {
            toast.error(errorText(e, "La signature n'a pas pu être enregistrée."));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog open>
            <DialogContent className="sm:max-w-lg" onInteractOutside={e => e.preventDefault()} onEscapeKeyDown={e => e.preventDefault()}
                           showCloseButton={false}>
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2"><FileSignature className="size-5" aria-hidden="true"/>À lire et signer</DialogTitle>
                    <DialogDescription>
                        Avant de continuer, lisez {items.length > 1 ? "ces documents" : "ce document"} de l&apos;association
                        {pending.documents.length && pending.privacyVersion ? ", puis signez-les." : ", puis signez."}
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-3">
                    {items.map(i => (
                        <div key={i.key} className="flex items-start gap-3 rounded-md border p-3">
                            <Checkbox id={`agree-${i.key}`} checked={checked.has(i.key)} className="mt-0.5"
                                      onCheckedChange={v => setChecked(prev => {
                                          const next = new Set(prev);
                                          if (v) next.add(i.key);
                                          else next.delete(i.key);
                                          return next;
                                      })}/>
                            <div className="space-y-1">
                                <Label htmlFor={`agree-${i.key}`} className="leading-snug">J&apos;ai lu et j&apos;accepte : {i.title}</Label>
                                <a href={i.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
                                    Ouvrir <ExternalLink className="size-3" aria-hidden="true"/>
                                </a>
                            </div>
                        </div>
                    ))}
                    <div className="space-y-1">
                        <Label htmlFor="agree-name">Signature : votre prénom et votre nom</Label>
                        <Input id="agree-name" value={name} onChange={e => setName(e.target.value)} maxLength={160} autoComplete="name"/>
                        <p className="text-xs text-muted-foreground">La date, ce nom et votre connexion sont conservés comme preuve de signature.</p>
                    </div>
                </div>

                <DialogFooter>
                    <Button onClick={() => void sign()} disabled={!allChecked || name.trim().length < 3 || busy}>
                        {busy && <Loader2 className="animate-spin"/>} Signer
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
