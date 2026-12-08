"use client";

import {useEffect, useState} from "react";
import {Archive, Download, Loader2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger} from "@/components/ui/dialog";
import {membershipRegisterAction} from "@/app/actions/users";

/**
 * The register of former volunteers (Bénévoles page): who was a member, from when to when, and
 * what they signed, kept 5 years after an account manager deleted their account, then
 * erased automatically. Can be downloaded as CSV, for an audit or a dispute.
 */

type Record = {
    id: string;
    name: string;
    email: string;
    joinedAt: number;
    leftAt: number;
    purgeAfter: number;
    signatures: {what: string; at: number; signatureName: string; ip: string | null}[];
};

const day = (t: number) => new Date(t).toLocaleDateString("fr-FR");
/** A quoted cell that a spreadsheet never runs as a formula (a name typed as "=HYPERLINK(…)") */
const quote = (v: string) => {
    const safe = /^[=+\-@\t\r\n]/.test(v) ? `'${v}` : v;
    return `"${safe.replace(/"/g, '""')}"`;
};

function toCsv(records: Record[]): string {
    const lines = [["Nom", "E-mail", "Inscription", "Suppression du compte", "Effacement prévu", "Document signé", "Signé le", "Nom saisi", "Adresse IP"].map(quote).join(";")];
    for (const r of records) {
        const base = [r.name, r.email, day(r.joinedAt), day(r.leftAt), day(r.purgeAfter)];
        if (!r.signatures.length) lines.push([...base, "", "", "", ""].map(quote).join(";"));
        for (const s of r.signatures) {
            lines.push([...base, s.what, new Date(s.at).toLocaleString("fr-FR"), s.signatureName, s.ip ?? ""].map(quote).join(";"));
        }
    }
    return "﻿" + lines.join("\r\n");
}

export function MembershipRegisterDialog() {
    const [open, setOpen] = useState(false);
    const [records, setRecords] = useState<Record[] | null>(null);

    useEffect(() => {
        if (!open) return;
        let active = true;
        void membershipRegisterAction().then(res => {
            if (active) setRecords("records" in res ? res.records ?? [] : []);
        });
        return () => {
            active = false;
        };
    }, [open]);

    const download = () => {
        if (!records) return;
        const url = URL.createObjectURL(new Blob([toCsv(records)], {type: "text/csv;charset=utf-8"}));
        const a = document.createElement("a");
        a.href = url;
        a.download = `registre-anciens-benevoles-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button variant="outline" className="gap-1"><Archive/> Anciens bénévoles</Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Registre des anciens bénévoles</DialogTitle>
                    <DialogDescription>
                        Quand un responsable supprime un compte, l&apos;association garde ici la trace de son
                        adhésion et de ses signatures pendant 5 ans, puis elles sont effacées automatiquement.
                    </DialogDescription>
                </DialogHeader>
                {records === null ? <Loader2 className="animate-spin"/> : records.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Aucun ancien bénévole pour l&apos;instant.</p>
                ) : (
                    <div className="space-y-3">
                        <Button variant="outline" size="sm" onClick={download}><Download/> Télécharger (CSV)</Button>
                        {records.map(r => (
                            <div key={r.id} className="rounded-md border p-3 text-sm space-y-1">
                                <div className="flex flex-wrap justify-between gap-2">
                                    <span className="font-medium">{r.name}</span>
                                    <span className="text-muted-foreground">{r.email}</span>
                                </div>
                                <p className="text-muted-foreground">
                                    Inscrit le {day(r.joinedAt)}, compte supprimé le {day(r.leftAt)} ·
                                    effacement prévu le {day(r.purgeAfter)}
                                </p>
                                {r.signatures.length === 0
                                    ? <p className="text-muted-foreground">Aucune signature enregistrée.</p>
                                    : (
                                        <ul className="list-disc pl-5">
                                            {r.signatures.map((s, i) => (
                                                <li key={i}>{s.what} — signé « {s.signatureName} » le {new Date(s.at).toLocaleString("fr-FR")}</li>
                                            ))}
                                        </ul>
                                    )}
                            </div>
                        ))}
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
