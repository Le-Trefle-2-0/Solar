"use client";

import {useCallback, useEffect, useState} from "react";
import {FileSignature, FileText, Loader2, ShieldCheck, Trash2} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {addMemberDocumentAction, listMemberDocumentsAction, retireMemberDocumentAction} from "@/app/actions/member-documents";

/**
 * The documents every volunteer signs (statutes, internal rules…), on the Bénévoles page: add a
 * PDF, replace it with a new version (same title: everyone signs again), or stop asking for it.
 * Volunteers sign them when they register, with the volunteers' privacy notice.
 */

type Doc = {id: string; title: string; version: number; fileId: string; createdAt: number; signed: number};

export function MemberDocumentsDialog({volunteers}: { volunteers: number }) {
    const [open, setOpen] = useState(false);
    const [docs, setDocs] = useState<Doc[] | null>(null);
    const [privacy, setPrivacy] = useState<{version: string; accepted: number} | null>(null);
    const [title, setTitle] = useState("");
    const [file, setFile] = useState<File | null>(null);
    const [busy, setBusy] = useState(false);
    const [confirm, confirmDialog] = useConfirm();

    const load = useCallback(async () => {
        const res = await listMemberDocumentsAction();
        setDocs("documents" in res ? res.documents ?? [] : []);
        setPrivacy("privacy" in res ? res.privacy ?? null : null);
    }, []);

    useEffect(() => {
        if (!open) return;
        const t = setTimeout(() => void load(), 0);
        return () => clearTimeout(t);
    }, [open, load]);

    const add = async () => {
        if (!file || title.trim().length < 2) return;
        if (file.type !== "application/pdf") return toast.error("Choisissez un fichier PDF.");
        const replacing = docs?.some(d => d.title === title.trim());
        if (replacing && !await confirm({
            title: `Nouvelle version de « ${title.trim()} » ?`,
            description: "Elle remplace la version en vigueur, et chaque bénévole devra la signer à sa prochaine visite.",
            action: "Publier",
        })) return;
        setBusy(true);
        try {
            const body = new FormData();
            body.append("file", file, file.name);
            const upload = await fetch("/api/files", {method: "POST", body});
            if (!upload.ok) throw new Error("upload");
            const {id} = await upload.json();
            const res = await addMemberDocumentAction({title: title.trim(), fileId: id});
            if (res.error) throw new Error(res.error);
            toast.success(res.replaced ? `Version ${res.version} publiée` : "Document ajouté",
                {description: "Les bénévoles le signeront à leur prochaine visite."});
            setTitle("");
            setFile(null);
            await load();
        } catch (e) {
            toast.error((e as Error).message === "upload" ? "Le fichier n'a pas pu être envoyé." : (e as Error).message);
        } finally {
            setBusy(false);
        }
    };

    const retire = async (doc: Doc) => {
        if (!await confirm({
            title: `Ne plus faire signer « ${doc.title} » ?`,
            description: "Les nouveaux bénévoles ne le signeront plus. Les signatures déjà données sont conservées.",
            action: "Retirer",
            destructive: true,
        })) return;
        const res = await retireMemberDocumentAction(doc.id);
        if (res.error) toast.error(res.error);
        await load();
    };

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button variant="outline" className="gap-1"><FileSignature/> Documents à signer</Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-2xl">
                {confirmDialog}
                <DialogHeader>
                    <DialogTitle>Documents à signer</DialogTitle>
                    <DialogDescription>
                        La notice de confidentialité et vos documents (statuts, règlement intérieur…) : chaque bénévole les signe à
                        son inscription. Une nouvelle version d&apos;un document (même titre) est à signer de nouveau par tous. Qui
                        n&apos;a pas encore signé : colonne « Signatures » et filtre « Signatures manquantes ».
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-2">
                    {/* Always to accept; a new version comes with a new notice (its date, in the code) */}
                    {privacy && (
                        <div className="flex items-center gap-3 rounded-md border px-3 py-2">
                            <ShieldCheck className="size-4 shrink-0 text-muted-foreground" aria-hidden="true"/>
                            <div className="flex-1 min-w-0">
                                <a href="/confidentialite/benevoles" target="_blank" rel="noreferrer" className="font-medium hover:underline">
                                    Notice de confidentialité des bénévoles
                                </a>
                                <p className="text-xs text-muted-foreground">
                                    Version du {new Date(`${privacy.version}T12:00:00`).toLocaleDateString("fr-FR")} · acceptée par {privacy.accepted} / {volunteers}
                                </p>
                            </div>
                        </div>
                    )}
                    {docs === null ? <Loader2 className="animate-spin"/> : docs.length === 0 ? (
                        <p className="text-sm text-muted-foreground">Aucun autre document pour l&apos;instant : seule la notice de confidentialité est à accepter.</p>
                    ) : docs.map(d => (
                        <div key={d.id} className="flex items-center gap-3 rounded-md border px-3 py-2">
                            <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true"/>
                            <div className="flex-1 min-w-0">
                                <a href={`/api/files/${d.fileId}`} target="_blank" rel="noreferrer" className="font-medium hover:underline">{d.title}</a>
                                <p className="text-xs text-muted-foreground">
                                    Version {d.version} du {new Date(d.createdAt).toLocaleDateString("fr-FR")} · signée par {d.signed} / {volunteers}
                                </p>
                            </div>
                            <Button variant="ghost" size="icon" aria-label={`Ne plus faire signer ${d.title}`} onClick={() => void retire(d)}>
                                <Trash2 className="size-4"/>
                            </Button>
                        </div>
                    ))}
                </div>

                <div className="space-y-3 rounded-md border p-3">
                    <p className="text-sm font-medium">Ajouter un document, ou une nouvelle version</p>
                    <div className="space-y-1">
                        <Label htmlFor="doc-title">Titre</Label>
                        <Input id="doc-title" value={title} onChange={e => setTitle(e.target.value)} maxLength={160} placeholder="Règlement intérieur"
                               list="doc-titles"/>
                        <datalist id="doc-titles">{docs?.map(d => <option key={d.id} value={d.title}/>)}</datalist>
                    </div>
                    <div className="space-y-1">
                        <Label htmlFor="doc-file">Fichier PDF</Label>
                        <Input id="doc-file" type="file" accept="application/pdf" onChange={e => setFile(e.target.files?.[0] ?? null)}/>
                    </div>
                    <Button onClick={() => void add()} disabled={busy || !file || title.trim().length < 2}>
                        {busy && <Loader2 className="animate-spin"/>} Publier
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
