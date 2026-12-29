"use client";

import {useMemo, useState} from "react";
import {FileSpreadsheet, Loader2} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/ui/table";
import {existingEmailsAction, inviteUserAction} from "@/app/actions/users";
import {guessMapping, invitees, parseCsv, type Grid, type Mapping} from "@/lib/bulk-invite";
import type {DisplayAccount} from "@/lib/interface";

/**
 * Inviting volunteers from a CSV or Excel file: choose the file, the sheet, say which column is
 * what, check the preview, invite. The file is read here, in the browser, and never sent: only
 * the invitations leave, one by one (the same as "Inviter un utilisateur"). Closing the window
 * forgets it.
 */

type Sheet = {name: string; rows: Grid};

const NONE = "none";
const FIELDS: {key: keyof Mapping; label: string}[] = [
    {key: "email", label: "Adresse e-mail"},
    {key: "name", label: "Nom complet"},
    {key: "firstName", label: "Prénom"},
    {key: "lastName", label: "Nom de famille"},
];

/** Who is asked for the administrative file: everyone, no one, or each row as a column says */
type DocumentsMode = "all" | "none" | "column";

const cellText = (v: unknown) => (v === null || v === undefined ? "" : v instanceof Date ? v.toLocaleDateString("fr-FR") : String(v)).trim();

async function readFile(file: File): Promise<Sheet[]> {
    if (/\.(csv|txt)$/i.test(file.name) || file.type === "text/csv") {
        return [{name: file.name, rows: parseCsv(await file.text())}];
    }
    if (/\.xlsx$/i.test(file.name)) {
        // Loaded only when an Excel file is chosen
        const {default: readXlsxFile} = await import("read-excel-file/browser");
        const sheets = await readXlsxFile(file);
        return sheets.map(s => ({
            name: s.sheet,
            rows: s.data.map(r => r.map(cellText)).filter(r => r.some(c => c !== "")),
        }));
    }
    throw new Error("unsupported");
}

export function BulkInviteDialog({roles, onInvited}: {
    roles: {name: string}[];
    onInvited: (accounts: DisplayAccount[]) => void;
}) {
    const [open, setOpen] = useState(false);
    const [sheets, setSheets] = useState<Sheet[] | null>(null);
    const [sheetIndex, setSheetIndex] = useState(0);
    const [hasHeader, setHasHeader] = useState(true);
    const [mapping, setMapping] = useState<Mapping>({email: null, name: null, firstName: null, lastName: null, documents: null});
    const [chosenRoles, setChosenRoles] = useState<string[]>([]);
    const [documentsMode, setDocumentsMode] = useState<DocumentsMode>("all");
    // For the rows whose cell is empty, when the column decides
    const [documentsWhenEmpty, setDocumentsWhenEmpty] = useState(true);
    const [existing, setExisting] = useState<Set<string>>(new Set());
    const [progress, setProgress] = useState<{done: number; total: number; failed: string[]} | null>(null);

    const sheet = sheets?.[sheetIndex] ?? null;
    const columns = useMemo(() => {
        const width = Math.max(0, ...(sheet?.rows.slice(0, 50).map(r => r.length) ?? [0]));
        return Array.from({length: width}, (_, i) => (hasHeader && sheet?.rows[0]?.[i]) || `Colonne ${i + 1}`);
    }, [sheet, hasHeader]);
    const byColumn = documentsMode === "column" && mapping.documents !== null;
    const result = useMemo(
        () => (sheet ? invitees(sheet.rows, {...mapping, documents: byColumn ? mapping.documents : null}, hasHeader, existing) : {valid: [], rejected: []}),
        [sheet, mapping, byColumn, hasHeader, existing],
    );
    const asksDocuments = (documents: boolean | null) =>
        documentsMode === "all" ? true : documentsMode === "none" ? false : (documents ?? documentsWhenEmpty);

    /** Everything about the file is forgotten. */
    const reset = () => {
        setSheets(null);
        setSheetIndex(0);
        setMapping({email: null, name: null, firstName: null, lastName: null, documents: null});
        setExisting(new Set());
        setProgress(null);
    };

    const chooseSheet = async (all: Sheet[], index: number) => {
        setSheetIndex(index);
        const rows = all[index]?.rows ?? [];
        const guessed = guessMapping(rows[0] ?? []);
        setMapping(guessed);
        // A column that looks like it says who gives their documents is used, as it can be seen and changed
        setDocumentsMode(guessed.documents !== null ? "column" : "all");
        // Addresses that already have an account are shown, and left out
        const emails = rows.flatMap(r => r).filter(c => c.includes("@")).slice(0, 2000);
        const res = await existingEmailsAction(emails);
        setExisting(new Set("emails" in res ? res.emails : []));
    };

    const onFile = async (file: File | undefined) => {
        if (!file) return;
        try {
            const read = await readFile(file);
            if (!read.length || read.every(s => s.rows.length === 0)) throw new Error("empty");
            setSheets(read);
            await chooseSheet(read, Math.max(0, read.findIndex(s => s.rows.length > 0)));
        } catch (e) {
            toast.error((e as Error).message === "unsupported"
                ? "Choisissez un fichier .csv ou .xlsx (pour un .xls ou un .ods, enregistrez-le d'abord en .xlsx)."
                : "Le fichier n'a pas pu être lu.");
        }
    };

    const invite = async () => {
        const list = result.valid;
        if (!list.length) return;
        const failed: string[] = [];
        const created: DisplayAccount[] = [];
        setProgress({done: 0, total: list.length, failed});
        // One at a time, as "Inviter un utilisateur" does: each sends its two e-mails
        for (const [i, person] of list.entries()) {
            const res = await inviteUserAction({name: person.name, email: person.email, roles: chosenRoles, requestMembership: asksDocuments(person.documents)});
            if (res.error || !res.user) failed.push(`${person.email} : ${res.error ?? "échec"}`);
            else {
                created.push({id: res.user.id, name: res.user.name, email: res.user.email, role: res.user.role as string, lastTicketTimestamp: 0, neverSignedIn: {hasAccess: false, invitation: res.invitation ?? null}});
                if (!res.invitation || res.invitation.sendError) failed.push(`${person.email} : compte créé, mais l'e-mail n'est pas parti (à renvoyer depuis « Invitations »)`);
            }
            setProgress({done: i + 1, total: list.length, failed: [...failed]});
        }
        onInvited(created);
        const sent = list.length - failed.length;
        toast.success(`${sent} invitation${sent > 1 ? "s" : ""} envoyée${sent > 1 ? "s" : ""}`,
            failed.length ? {description: `${failed.length} n'ont pas pu partir.`} : undefined);
        if (!failed.length) {
            setOpen(false);
            reset();
        }
    };

    const running = !!progress && progress.done < progress.total;
    const mapped = mapping.email !== null && (mapping.name !== null || mapping.firstName !== null || mapping.lastName !== null)
        && (documentsMode !== "column" || mapping.documents !== null);

    return (
        <Dialog open={open} onOpenChange={o => {
            if (running) return;
            setOpen(o);
            if (!o) reset();
        }}>
            <DialogTrigger asChild>
                <Button variant="outline" size="icon" title="Inviter depuis un fichier">
                    <FileSpreadsheet/>
                </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Inviter depuis un fichier</DialogTitle>
                    <DialogDescription>
                        Un fichier CSV ou Excel (.xlsx). Il est lu dans votre navigateur et n&apos;est jamais envoyé ni conservé :
                        seules les invitations partent, et il est oublié à la fermeture de cette fenêtre.
                    </DialogDescription>
                </DialogHeader>

                {!sheets ? (
                    <Input type="file" accept=".csv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                           onChange={e => void onFile(e.target.files?.[0])} aria-label="Fichier à importer"/>
                ) : (
                    <div className="space-y-4">
                        <div className="flex flex-wrap items-end gap-4">
                            {sheets.length > 1 && (
                                <div className="space-y-1">
                                    <Label>Feuille</Label>
                                    <Select value={String(sheetIndex)} onValueChange={v => void chooseSheet(sheets, Number(v))}>
                                        <SelectTrigger className="w-[200px]"><SelectValue/></SelectTrigger>
                                        <SelectContent>
                                            {sheets.map((s, i) => <SelectItem key={i} value={String(i)}>{`${s.name} (${s.rows.length} lignes)`}</SelectItem>)}
                                        </SelectContent>
                                    </Select>
                                </div>
                            )}
                            <label className="flex items-center gap-2 text-sm">
                                <Checkbox checked={hasHeader} onCheckedChange={v => setHasHeader(!!v)}/>
                                La première ligne contient les titres des colonnes
                            </label>
                            <Button variant="ghost" size="sm" onClick={reset} disabled={running}>Choisir un autre fichier</Button>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            {FIELDS.map(f => (
                                <div key={f.key} className="space-y-1">
                                    <Label>{f.label}</Label>
                                    <Select value={mapping[f.key] === null ? NONE : String(mapping[f.key])}
                                            onValueChange={v => setMapping(m => ({...m, [f.key]: v === NONE ? null : Number(v)}))}>
                                        <SelectTrigger><SelectValue/></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value={NONE}>—</SelectItem>
                                            {columns.map((c, i) => <SelectItem key={i} value={String(i)}>{c}</SelectItem>)}
                                        </SelectContent>
                                    </Select>
                                </div>
                            ))}
                        </div>
                        <p className="text-xs text-muted-foreground">Le nom vient de « Nom complet », ou à défaut du prénom et du nom de famille réunis.</p>

                        <div className="space-y-2">
                            <Label>Rôles donnés aux invités</Label>
                            <div className="flex flex-wrap gap-3">
                                {roles.map(r => (
                                    <label key={r.name} className="flex items-center gap-2 text-sm">
                                        <Checkbox checked={chosenRoles.includes(r.name)}
                                                  onCheckedChange={v => setChosenRoles(prev => v ? [...prev, r.name] : prev.filter(x => x !== r.name))}/>
                                        {r.name}
                                    </label>
                                ))}
                            </div>
                        </div>

                        <div className="space-y-2">
                            <Label>Dossier administratif (documents d&apos;adhésion) à la première connexion</Label>
                            <div className="flex flex-wrap items-center gap-3">
                                <Select value={documentsMode} onValueChange={v => setDocumentsMode(v as DocumentsMode)}>
                                    <SelectTrigger className="w-[260px]" aria-label="Dossier administratif"><SelectValue/></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all">Demandé à tous les invités</SelectItem>
                                        <SelectItem value="none">Demandé à personne</SelectItem>
                                        <SelectItem value="column">Selon une colonne oui / non</SelectItem>
                                    </SelectContent>
                                </Select>
                                {documentsMode === "column" && (
                                    <>
                                        <Select value={mapping.documents === null ? NONE : String(mapping.documents)}
                                                onValueChange={v => setMapping(m => ({...m, documents: v === NONE ? null : Number(v)}))}>
                                            <SelectTrigger className="w-[200px]" aria-label="Colonne du dossier administratif"><SelectValue placeholder="Colonne"/></SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value={NONE}>Choisir la colonne</SelectItem>
                                                {columns.map((c, i) => <SelectItem key={i} value={String(i)}>{c}</SelectItem>)}
                                            </SelectContent>
                                        </Select>
                                        <label className="flex items-center gap-2 text-sm">
                                            <Checkbox checked={documentsWhenEmpty} onCheckedChange={v => setDocumentsWhenEmpty(!!v)}/>
                                            Demandé aussi quand la case est vide
                                        </label>
                                    </>
                                )}
                            </div>
                            {documentsMode === "column" && (
                                <p className="text-xs text-muted-foreground">
                                    Oui : VRAI, TRUE, oui, x, 1 ou une case cochée. Non : FAUX, FALSE, non, 0. Une autre valeur écarte la ligne.
                                </p>
                            )}
                        </div>

                        {mapped && (
                            <div className="space-y-2">
                                <p className="text-sm font-medium">
                                    {result.valid.length} invitation{result.valid.length > 1 ? "s" : ""} prête{result.valid.length > 1 ? "s" : ""}
                                    {result.rejected.length > 0 && `, ${result.rejected.length} ligne${result.rejected.length > 1 ? "s" : ""} écartée${result.rejected.length > 1 ? "s" : ""}`}
                                </p>
                                <div className="max-h-56 overflow-y-auto rounded-md border">
                                    <Table>
                                        <TableHeader>
                                            <TableRow><TableHead className="w-16">Ligne</TableHead><TableHead>Nom</TableHead><TableHead>E-mail</TableHead><TableHead>Dossier</TableHead></TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {result.valid.slice(0, 100).map(p => (
                                                <TableRow key={p.line}><TableCell>{p.line}</TableCell><TableCell>{p.name}</TableCell><TableCell>{p.email}</TableCell>
                                                    <TableCell>{asksDocuments(p.documents) ? "Demandé" : "Non demandé"}</TableCell></TableRow>
                                            ))}
                                            {result.rejected.map(r => (
                                                <TableRow key={`x${r.line}`} className="text-muted-foreground">
                                                    <TableCell>{r.line}</TableCell><TableCell colSpan={3}>Écartée : {r.reason}</TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            </div>
                        )}

                        {progress && (
                            <div className="space-y-1 text-sm">
                                <p>{progress.done} / {progress.total} invitations envoyées</p>
                                {progress.failed.map(f => <p key={f} className="text-destructive">{f}</p>)}
                            </div>
                        )}
                    </div>
                )}

                <DialogFooter>
                    <Button onClick={() => void invite()} disabled={!mapped || !result.valid.length || running}>
                        {running && <Loader2 className="animate-spin"/>}
                        {running ? "Invitations en cours…" : `Inviter ${result.valid.length || ""}`.trim()}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
