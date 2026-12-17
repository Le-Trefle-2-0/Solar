"use client";

import {useState, type ReactNode} from "react";
import {ListFilter, MailWarning, Trash, X} from "lucide-react";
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
    /** "missing": those with something still to sign (privacy notice, documents) */
    signatures?: "all" | "missing";
};

const rolesOf = (role: string | null | undefined) =>
    (role || "").split(",").map(r => r.trim()).filter(r => r && r !== DEFAULT_ROLE);

export function matchesFilters(user: DisplayAccount, filter: VolunteerFilter, now = Date.now()): boolean {
    if (filter.roles.length) {
        const roles = rolesOf(user.role);
        const wanted = filter.roles.some(r => (r === NO_ROLE ? roles.length === 0 : roles.includes(r)));
        if (!wanted) return false;
    }
    if (filter.signatures === "missing" && !user.pendingSignatures?.length) return false;
    const lastSeen = Math.max(user.lastTicketTimestamp || 0, user.lastLoginAt || 0);
    switch (filter.activity) {
        case "inactive":
            return now - lastSeen >= INACTIVE_DAYS * DAY_MS;
        case "neverSignedIn":
            return !user.lastLoginAt;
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

/** The other filters, above the table: activity and signatures (roles are in their column). */
export function VolunteerFilters({value, onChange}: {
    value: VolunteerFilter;
    onChange: (f: VolunteerFilter) => void;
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
            <Select value={value.signatures ?? "all"} onValueChange={v => onChange({...value, signatures: v as "all" | "missing"})}>
                <SelectTrigger className="w-[200px]" aria-label="Signatures">
                    <SelectValue/>
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="all">Toutes signatures</SelectItem>
                    <SelectItem value="missing">Signatures manquantes</SelectItem>
                </SelectContent>
            </Select>
        </>
    );
}

type RemindResult = {error?: string; sent?: number; failed?: number; skipped?: number; at?: number; ids?: string[]};
type RemoveResult = {error?: string; deleted?: string[]; refused?: {id: string; error: string}[]};

export function BulkActions({selected, onClear, remind, remove, onReminded, onRemoved}: {
    selected: DisplayAccount[];
    onClear: () => void;
    remind: (ids: string[]) => Promise<RemindResult>;
    remove: (ids: string[]) => Promise<RemoveResult>;
    onReminded: (ids: string[], at: number) => void;
    onRemoved: (ids: string[]) => void;
}) {
    const [busy, setBusy] = useState(false);
    const [confirm, dialog] = useConfirm();
    if (!selected.length) return dialog;
    const ids = selected.map(u => u.id);
    const count = `${selected.length} bénévole${selected.length > 1 ? "s" : ""}`;

    const sendReminder = async () => {
        if (!await confirm({
            title: `Relancer ${count} ?`,
            description: selected.length > 1
                ? "Un e-mail leur dit que vous ne les avez pas vus depuis un moment, les invite à se reconnecter s'ils veulent continuer, et prévient que leur accès pourra être fermé sinon."
                : "Un e-mail lui dit que vous ne l'avez pas vu depuis un moment, l'invite à se reconnecter s'il veut continuer, et prévient que son accès pourra être fermé sinon.",
            action: "Envoyer",
        })) return;
        setBusy(true);
        try {
            const res = await remind(ids);
            if (res.error) throw new Error(res.error);
            onReminded(res.ids ?? [], res.at ?? Date.now());
            const sent = res.sent ?? 0;
            const notes = [
                res.failed ? `${res.failed} n'${res.failed > 1 ? "ont" : "a"} pas pu partir.` : "",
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
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void sendReminder()}>
                    <MailWarning/> Envoyer un rappel
                </Button>
                <Button variant="outline" size="sm" disabled={busy} className="text-destructive" onClick={() => void removeAccounts()}>
                    <Trash/> Supprimer
                </Button>
                <Button variant="ghost" size="sm" onClick={onClear}><X/> Désélectionner</Button>
            </div>
        </div>
    );
}
