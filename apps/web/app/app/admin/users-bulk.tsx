"use client";

import {useState, type ReactNode} from "react";
import {FileWarning, ListFilter, MailWarning, Trash, X} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {DEFAULT_ROLE} from "@/lib/permissions";
import type {DisplayAccount} from "@/lib/interface";

/**
 * The Bénévoles page's filters (roles, activity) and what can be done to several accounts at once
 * (remind those who no longer come, close accounts), to keep no forgotten access open.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** No écoute and no sign-in for this long: inactive. */
export const INACTIVE_DAYS = 90;
/** Accounts without any role */
const NO_ROLE = "__none";

export type VolunteerFilter = {
    /** Shown when holding any of these roles (NO_ROLE: those without any); empty: everyone */
    roles: string[];
    activity: "all" | "inactive" | "neverSignedIn" | "neverListened";
    /** "missing": those with something still to sign (privacy notice, documents); "done": nothing left */
    signatures?: "all" | "missing" | "done";
    /** Shown when their documents are in one of these states; empty: everyone */
    documents?: DocumentsState[];
    /** Those whose administrative file is not complete: documents not validated, or something to sign */
    incomplete?: boolean;
};

/** Where a member's documents stand (the Documents column) */
export const DOCUMENT_STATES = [
    {value: "validated", label: "Validé"},
    {value: "submitted", label: "Envoyé, à vérifier"},
    {value: "rejected", label: "Refusé"},
    {value: "missing", label: "Manquant"},
] as const;
export type DocumentsState = typeof DOCUMENT_STATES[number]["value"];

/** Anything else than these is shown, and counted, as missing */
export const documentsStateOf = (user: Pick<DisplayAccount, "documentsStatus">): DocumentsState =>
    DOCUMENT_STATES.some(s => s.value === user.documentsStatus) ? user.documentsStatus as DocumentsState : "missing";

/** The administrative file is complete: documents validated and nothing left to sign */
export const fileComplete = (user: DisplayAccount) =>
    documentsStateOf(user) === "validated" && !user.pendingSignatures?.length;

const rolesOf = (role: string | null | undefined) =>
    (role || "").split(",").map(r => r.trim()).filter(r => r && r !== DEFAULT_ROLE);

export function matchesFilters(user: DisplayAccount, filter: VolunteerFilter, now = Date.now()): boolean {
    if (filter.roles.length) {
        const roles = rolesOf(user.role);
        const wanted = filter.roles.some(r => (r === NO_ROLE ? roles.length === 0 : roles.includes(r)));
        if (!wanted) return false;
    }
    if (filter.signatures === "missing" && !user.pendingSignatures?.length) return false;
    if (filter.signatures === "done" && user.pendingSignatures?.length) return false;
    if (filter.documents?.length && !filter.documents.includes(documentsStateOf(user))) return false;
    if (filter.incomplete && fileComplete(user)) return false;
    const lastSeen = Math.max(user.lastTicketTimestamp || 0, user.lastLoginAt || 0);
    switch (filter.activity) {
        case "inactive":
            return now - lastSeen >= INACTIVE_DAYS * DAY_MS;
        case "neverSignedIn":
            return !!user.neverSignedIn;
        case "neverListened":
            return !user.lastTicketTimestamp;
        default:
            return true;
    }
}

/**
 * The Rôles column's filter, as in a spreadsheet: every role ticked shows everyone; untick some
 * and only the accounts holding at least one ticked role stay (« Sans rôle »: those with none).
 */
export function RoleColumnFilter({roles, value, onChange, icon, open, onOpenChange}: {
    roles: {name: string}[];
    value: VolunteerFilter;
    onChange: (f: VolunteerFilter) => void;
    icon?: (role: string) => ReactNode;
    /**
     * Held by the table: its column heads are drawn again on every change, which would close the
     * menu after each box ticked
     */
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const all = [...roles.map(r => r.name), NO_ROLE];
    // An empty list means no filter: everything ticked
    const ticked = new Set(value.roles.length ? value.roles : all);
    const set = (next: Set<string>) => onChange({...value, roles: all.every(r => next.has(r)) ? [] : all.filter(r => next.has(r))});
    const toggle = (role: string, on: boolean) => {
        const next = new Set(ticked);
        if (on) next.add(role);
        else next.delete(role);
        set(next);
    };
    const active = value.roles.length > 0;
    const allTicked = !active;

    return (
        <DropdownMenu open={open} onOpenChange={onOpenChange}>
            <DropdownMenuTrigger asChild>
                <Button variant={active ? "secondary" : "ghost"} size="sm" className="h-8 gap-1 px-2"
                        aria-label={active ? `Rôles : filtre sur ${value.roles.length} rôle${value.roles.length > 1 ? "s" : ""}` : "Filtrer par rôle"}>
                    Rôles
                    <ListFilter className={active ? "text-primary" : "text-muted-foreground"}/>
                    {active && <span className="rounded bg-primary px-1 text-[10px] leading-4 text-primary-foreground">{value.roles.length}</span>}
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" className="max-h-[60vh] overflow-y-auto">
                <DropdownMenuLabel>Afficher les comptes ayant</DropdownMenuLabel>
                <DropdownMenuCheckboxItem checked={allTicked}
                                          onSelect={e => e.preventDefault()}
                                          onCheckedChange={() => set(allTicked ? new Set() : new Set(all))}>
                    (Tout sélectionner)
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator/>
                {roles.map(r => (
                    <DropdownMenuCheckboxItem key={r.name} checked={ticked.has(r.name)}
                                              onSelect={e => e.preventDefault()}
                                              onCheckedChange={on => toggle(r.name, !!on)}>
                        <span className="flex min-w-0 items-center gap-2">
                            {icon?.(r.name)}
                            <span className="truncate">{r.name}</span>
                        </span>
                    </DropdownMenuCheckboxItem>
                ))}
                <DropdownMenuCheckboxItem checked={ticked.has(NO_ROLE)} onSelect={e => e.preventDefault()}
                                          onCheckedChange={on => toggle(NO_ROLE, !!on)}>
                    (Sans rôle)
                </DropdownMenuCheckboxItem>
                {active && (
                    <>
                        <DropdownMenuSeparator/>
                        <DropdownMenuItem onSelect={() => onChange({...value, roles: []})}>
                            <X/> Effacer le filtre
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/** A column head that filters, as Rôles: the column's name, with what is filtered on */
function FilterHead({label, active, count, title, open, onOpenChange, children}: {
    label: string;
    active: boolean;
    count?: number;
    title: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    children: ReactNode;
}) {
    return (
        <DropdownMenu open={open} onOpenChange={onOpenChange}>
            <DropdownMenuTrigger asChild>
                <Button variant={active ? "secondary" : "ghost"} size="sm" className="h-8 gap-1 px-2" aria-label={title}>
                    {label}
                    <ListFilter className={active ? "text-primary" : "text-muted-foreground"}/>
                    {active && count !== undefined && <span className="rounded bg-primary px-1 text-[10px] leading-4 text-primary-foreground">{count}</span>}
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center">{children}</DropdownMenuContent>
        </DropdownMenu>
    );
}

/** The Documents column's filter: the states to show (every one ticked: everyone) */
export function DocumentsColumnFilter({value, onChange, counts, open, onOpenChange}: {
    value: VolunteerFilter;
    onChange: (f: VolunteerFilter) => void;
    /** How many accounts are in each state, among those the other filters leave */
    counts: Record<DocumentsState, number>;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const all = DOCUMENT_STATES.map(s => s.value);
    const ticked = new Set<DocumentsState>(value.documents?.length ? value.documents : all);
    const set = (next: Set<DocumentsState>) => onChange({...value, documents: all.every(s => next.has(s)) ? [] : all.filter(s => next.has(s))});
    const active = !!value.documents?.length;
    return (
        <FilterHead label="Documents" active={active} count={value.documents?.length} open={open} onOpenChange={onOpenChange}
                    title={active ? `Documents : ${value.documents!.map(v => DOCUMENT_STATES.find(s => s.value === v)!.label.toLowerCase()).join(", ")}` : "Filtrer par documents"}>
            <DropdownMenuLabel>Afficher les documents</DropdownMenuLabel>
            <DropdownMenuCheckboxItem checked={!active} onSelect={e => e.preventDefault()}
                                      onCheckedChange={() => set(active ? new Set(all) : new Set())}>
                (Tout sélectionner)
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator/>
            {DOCUMENT_STATES.map(s => (
                <DropdownMenuCheckboxItem key={s.value} checked={ticked.has(s.value)} onSelect={e => e.preventDefault()}
                                          onCheckedChange={on => {
                                              const next = new Set(ticked);
                                              if (on) next.add(s.value);
                                              else next.delete(s.value);
                                              set(next);
                                          }}>
                    <span className="flex w-full items-center justify-between gap-4">
                        {s.label}
                        <span className="text-xs tabular-nums text-muted-foreground">{counts[s.value]}</span>
                    </span>
                </DropdownMenuCheckboxItem>
            ))}
            {active && (
                <>
                    <DropdownMenuSeparator/>
                    <DropdownMenuItem onSelect={() => onChange({...value, documents: []})}><X/> Effacer le filtre</DropdownMenuItem>
                </>
            )}
        </FilterHead>
    );
}

/** The Signatures column's filter: up to date, or something left to sign */
export function SignaturesColumnFilter({value, onChange, counts, open, onOpenChange}: {
    value: VolunteerFilter;
    onChange: (f: VolunteerFilter) => void;
    counts: {done: number; missing: number};
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const current = value.signatures ?? "all";
    const active = current !== "all";
    const pick = (signatures: "all" | "missing" | "done") => onChange({...value, signatures});
    return (
        <FilterHead label="Signatures" active={active} open={open} onOpenChange={onOpenChange}
                    title={active ? `Signatures : ${current === "missing" ? "à signer" : "à jour"}` : "Filtrer par signatures"}>
            <DropdownMenuLabel>Afficher les comptes</DropdownMenuLabel>
            {([["all", "Tous", counts.done + counts.missing], ["missing", "Avec des documents à signer", counts.missing], ["done", "À jour", counts.done]] as const).map(([v, label, n]) => (
                <DropdownMenuCheckboxItem key={v} checked={current === v} onCheckedChange={() => pick(v)}>
                    <span className="flex w-full items-center justify-between gap-4">
                        {label}
                        <span className="text-xs tabular-nums text-muted-foreground">{n}</span>
                    </span>
                </DropdownMenuCheckboxItem>
            ))}
        </FilterHead>
    );
}

/**
 * The other filters, above the table: activity, and the administrative file as a whole (documents
 * and signatures have their own filter in their column, as roles).
 */
export function VolunteerFilters({value, onChange, incompleteCount}: {
    value: VolunteerFilter;
    onChange: (f: VolunteerFilter) => void;
    /** Accounts whose file is not complete, among those the other filters leave */
    incompleteCount: number;
}) {
    return (
        <>
            <Select value={value.activity} onValueChange={v => onChange({...value, activity: v as VolunteerFilter["activity"]})}>
                <SelectTrigger className="w-[230px]" aria-label="Activité">
                    <SelectValue/>
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="all">Toute activité</SelectItem>
                    <SelectItem value="inactive">{`Inactifs depuis ${INACTIVE_DAYS} jours`}</SelectItem>
                    <SelectItem value="neverSignedIn">Jamais connectés</SelectItem>
                    <SelectItem value="neverListened">Aucune écoute prise</SelectItem>
                </SelectContent>
            </Select>
            <Select value={value.incomplete ? "incomplete" : "all"} onValueChange={v => onChange({...value, incomplete: v === "incomplete"})}>
                <SelectTrigger className="w-[260px]" aria-label="Dossier administratif">
                    <SelectValue/>
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="all">Tous les dossiers</SelectItem>
                    <SelectItem value="incomplete">
                        <FileWarning className="text-amber-600"/> Dossier incomplet ({incompleteCount})
                    </SelectItem>
                </SelectContent>
            </Select>
        </>
    );
}

type RemindResult = {error?: string; sent?: number; failed?: number; skipped?: number; nothingToDo?: number; at?: number; ids?: string[]};
type RemoveResult = {error?: string; deleted?: string[]; refused?: {id: string; error: string}[]};

export function BulkActions({selected, onClear, remind, remindFile, remove, onReminded, onRemoved}: {
    selected: DisplayAccount[];
    onClear: () => void;
    remind: (ids: string[]) => Promise<RemindResult>;
    /** What each still has to do for their administrative file, by e-mail */
    remindFile: (ids: string[]) => Promise<RemindResult>;
    remove: (ids: string[]) => Promise<RemoveResult>;
    onReminded: (ids: string[], at: number) => void;
    onRemoved: (ids: string[]) => void;
}) {
    const [busy, setBusy] = useState(false);
    const [confirm, dialog] = useConfirm();
    if (!selected.length) return dialog;
    const ids = selected.map(u => u.id);
    const count = `${selected.length} bénévole${selected.length > 1 ? "s" : ""}`;

    // Those with something to do on their side: documents to send (not waiting for a check) or to sign
    const fileTodo = selected.filter(u => !["validated", "submitted"].includes(documentsStateOf(u)) || u.pendingSignatures?.length).length;

    const sendReminder = async (kind: "inactivity" | "file") => {
        if (!await confirm(kind === "file" ? {
            title: `Rappeler son dossier à ${fileTodo > 1 ? `${fileTodo} bénévoles` : fileTodo ? "1 bénévole" : "personne"} ?`,
            description: (fileTodo
                ? "Un e-mail dit à chacun ce qu'il lui reste à faire : les informations et documents à envoyer (avec le motif d'un refus), les documents à signer, et qu'il suffit de se connecter à Solar."
                : "Aucune des personnes choisies n'a quelque chose à faire de son côté.")
                + (selected.length > fileTodo ? ` ${selected.length - fileTodo} ne ${selected.length - fileTodo > 1 ? "seront" : "sera"} pas écrit${selected.length - fileTodo > 1 ? "s" : ""} : dossier complet, ou envoyé et en attente de vérification.` : ""),
            action: "Envoyer",
        } : {
            title: `Relancer ${count} ?`,
            description: selected.length > 1
                ? "Un e-mail leur dit que vous ne les avez pas vus depuis un moment, les invite à se reconnecter s'ils veulent continuer, et prévient que leur accès pourra être fermé sinon."
                : "Un e-mail lui dit que vous ne l'avez pas vu depuis un moment, l'invite à se reconnecter s'il veut continuer, et prévient que son accès pourra être fermé sinon.",
            action: "Envoyer",
        })) return;
        if (kind === "file" && !fileTodo) return;
        setBusy(true);
        try {
            const res = await (kind === "file" ? remindFile : remind)(ids);
            if (res.error) throw new Error(res.error);
            onReminded(res.ids ?? [], res.at ?? Date.now());
            const sent = res.sent ?? 0;
            const notes = [
                res.failed ? `${res.failed} n'${res.failed > 1 ? "ont" : "a"} pas pu partir.` : "",
                res.nothingToDo ? `${res.nothingToDo} sans rien à faire de leur côté, non écrit${res.nothingToDo > 1 ? "s" : ""}.` : "",
                res.skipped ? `${res.skipped} compte${res.skipped > 1 ? "s" : ""} suspendu${res.skipped > 1 ? "s" : ""} ou supprimé${res.skipped > 1 ? "s" : ""}, non relancé${res.skipped > 1 ? "s" : ""}.` : "",
            ].filter(Boolean).join(" ");
            (sent ? toast.success : toast.error)(
                sent ? `${sent} e-mail${sent > 1 ? "s" : ""} envoyé${sent > 1 ? "s" : ""}` : "Aucun e-mail envoyé",
                notes ? {description: notes} : undefined);
        } catch {
            toast.error("Les rappels n'ont pas pu être envoyés");
        } finally {
            setBusy(false);
        }
    };

    const removeAccounts = async () => {
        if (!await confirm({
            title: `Supprimer ${count} ?`,
            description: "Leurs données personnelles, documents et accès sont effacés, leurs inscriptions à venir retirées. Leurs messages restent dans l'historique des écoutes, sans leur nom. Le registre des anciens bénévoles garde 5 ans la trace de leur adhésion et de leurs signatures. C'est définitif.",
            action: "Supprimer",
            destructive: true,
        })) return;
        setBusy(true);
        try {
            const res = await remove(ids);
            if (res.error) throw new Error(res.error);
            onRemoved(res.deleted ?? []);
            if (res.refused?.length) {
                toast.warning(`${res.deleted?.length ?? 0} supprimé(s), ${res.refused.length} refusé(s)`, {description: res.refused[0].error});
            } else {
                toast.success(`${res.deleted?.length ?? 0} compte(s) supprimé(s)`);
            }
        } catch {
            toast.error("La suppression a échoué");
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border bg-muted/50 px-3 py-2" role="region" aria-label="Actions sur la sélection">
            {dialog}
            <span className="text-sm font-medium">{count} sélectionné{selected.length > 1 ? "s" : ""}</span>
            <div className="ml-auto flex flex-wrap gap-2">
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void sendReminder("file")}
                        title="Dire à chacun ce qu'il lui reste à envoyer ou à signer">
                    <FileWarning/> Rappeler le dossier
                </Button>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void sendReminder("inactivity")}
                        title="Relancer ceux qui ne viennent plus">
                    <MailWarning/> Relancer les inactifs
                </Button>
                <Button variant="outline" size="sm" disabled={busy} className="text-destructive" onClick={() => void removeAccounts()}>
                    <Trash/> Supprimer
                </Button>
                <Button variant="ghost" size="sm" onClick={onClear}><X/> Désélectionner</Button>
            </div>
        </div>
    );
}
