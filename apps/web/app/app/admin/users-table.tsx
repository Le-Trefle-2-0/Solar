"use client";

import * as React from "react";
import {DEFAULT_ROLE} from "@/lib/permissions";
import {useState} from "react";
import {
    ColumnDef,
    ColumnFiltersState,
    flexRender,
    getCoreRowModel,
    getFilteredRowModel,
    getPaginationRowModel,
    getSortedRowModel,
    SortingState,
    useReactTable,
    VisibilityState,
} from "@tanstack/react-table";
import * as Icons from "lucide-react";
import {
    ArrowUpDown,
    Check,
    ChevronDown,
    ChevronsUpDown,
    FileCheck,
    FileSignature,
    FileClock,
    FileX,
    IdCardLanyard,
    Info,
    MoreHorizontal,
    ShieldCheck,
    Trash,
    UserPen,
    UserPlus,
    X
} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Badge} from "@/components/ui/badge";
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {Form, FormControl, FormField, FormItem, FormLabel, FormMessage,} from "@/components/ui/form"
import {Input} from "@/components/ui/input";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow,} from "@/components/ui/table";
import {DisplayAccount} from "@/lib/interface";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    Command,
    CommandGroup,
    CommandItem,
    CommandList,
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
    Label,
    Popover,
    PopoverContent,
    PopoverTrigger
} from "@/components/ui";
import {z} from "zod";
import {useForm} from "react-hook-form";
import {zodResolver} from "@hookform/resolvers/zod";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useRouter} from "next/navigation";
import {apiFetch} from "@/lib/api";
import {
    deleteUserAction,
    deleteUsersAction,
    inviteUserAction,
    rejectDocumentAction,
    requestAllRenewalAction,
    requestRenewalAction,
    sendFileReminderAction,
    sendInactivityReminderAction,
    validateDocumentsAction
} from "@/app/actions/users";
import {
    BulkActions,
    DOCUMENT_STATES,
    DocumentsColumnFilter,
    documentsStateOf,
    type DocumentsState,
    fileComplete,
    matchesFilters,
    RoleColumnFilter,
    SignaturesColumnFilter,
    VolunteerFilters,
    type VolunteerFilter,
} from "./users-bulk";
import {BulkInviteDialog} from "./bulk-invite";
import {MemberDocumentsDialog} from "./member-documents";
import {InvitationBadge, InvitationsDialog} from "./invitations";
import {MembershipRegisterDialog} from "./membership-register";
import {format} from "date-fns";
import {fr} from "date-fns/locale";
import {Textarea} from "@/components/ui/textarea";
import {AdminValidationView} from "@/components/users/admin-validation-view";
import {HoverCard, HoverCardContent, HoverCardTrigger} from "@/components/ui/hover-card";
import {LatenessCell, latenessCount} from "./lateness-cell";
import {roleColorOf} from "@/lib/role-colors";

const FormSchema = z.object({
    name: z.string(),
    email: z.string(),
    // No role = no access (stored as the hidden default role)
    roles: z.array(z.string()),
    requestMembership: z.boolean(),
});

interface DataTableProps {
    data: DisplayAccount[];
    availableRoles: { id: string, name: string, icon?: string | null, color?: string | null, weight?: number }[];
}

const RolesFormSchema = z.object({
    // No role selected removes every access (the API stores the hidden default role)
    roles: z.array(z.string())
});

/** A member's roles as shown in the UI: the hidden default role is left out. */
const visibleRoles = (role: string | null | undefined) =>
    (role || '').split(',').map(r => r.trim()).filter(r => r && r !== DEFAULT_ROLE);

interface UserActionsCellProps {
    account: DisplayAccount;
    availableRoles: DataTableProps["availableRoles"];
    setUsers: React.Dispatch<React.SetStateAction<DisplayAccount[]>>;
    setDialogOpen: (open: boolean) => void;
    setValidationViewAccount: (account: DisplayAccount | null) => void;
}

function UserActionsCell({account, availableRoles, setUsers, setDialogOpen, setValidationViewAccount}: UserActionsCellProps) {
    const router = useRouter();
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [editDialogOpen, setEditDialogOpen] = useState(false);
    const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
    const [rejectType, setRejectType] = useState<'idCard' | 'casier' | null>(null);
    const [rejectReasonText, setRejectReasonText] = useState("");
    const [deleting, setDeleting] = useState(false);

    async function onSubmit(formData: z.infer<typeof RolesFormSchema>) {
        try {
            const {user: userData} = await apiFetch(`/v1/admin/users/${account.id}/role`, {
                method: 'POST',
                body: JSON.stringify({roles: formData.roles}),
            });
            setUsers((prev) =>
                prev.map((u) =>
                    u.id === userData.id
                        ? {
                            ...u,
                            role: userData.role as string,
                        }
                        : u
                )
            );

            setEditDialogOpen(false);
            toast("Rôles modifiés")
            // Reset to the roles just saved: reset() alone went back to the old ones next time
            form.reset({roles: formData.roles});
        } catch (e: any) {
            return toast("Erreur lors de la modification", {
                description: (
                    <pre className="mt-2 w-[320px] rounded-md bg-neutral-950 p-4">
                      <code className="text-white">{String(e?.message || e)}</code>
                    </pre>
                )
            });
        }
    }

    const form = useForm<z.infer<typeof RolesFormSchema>>({
        resolver: zodResolver(RolesFormSchema),
        defaultValues: {
            roles: visibleRoles(account.role),
        },
    });

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button variant="ghost" className="h-8 w-8 p-0">
                        <span className="sr-only">Actions pour {account.name}</span>
                        <MoreHorizontal/>
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => router.push(`/app/admin/user/${account.id}`)}>
                        <Info/> Voir le profil
                    </DropdownMenuItem>
                    <DropdownMenuSeparator/>
                    <DropdownMenuItem onClick={() => setValidationViewAccount(account)}>
                        <ShieldCheck/> Validation administrative
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => {
                        toast.promise(requestRenewalAction(account.id), {
                            loading: 'Demande de renouvellement...',
                            success: () => {
                                router.refresh();
                                return 'Renouvellement demandé';
                            },
                            error: 'Erreur lors de la demande'
                        });
                    }}>
                        <FileClock/> Demander renouvellement
                    </DropdownMenuItem>
                    <DropdownMenuSeparator/>
                    <DropdownMenuItem
                        onClick={() => navigator.clipboard.writeText(account.id)
                            .then(() => toast.success("Identifiant copié"))
                            .catch(() => toast.error("Impossible de copier l'identifiant"))}
                    >
                        <IdCardLanyard/> Copier l'identifiant
                    </DropdownMenuItem>
                    <DropdownMenuSeparator/>
                    <DropdownMenuItem onClick={() => setEditDialogOpen(true)}>
                        <UserPen/> Modifier le rôle
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setDeleteDialogOpen(true)}
                                      className="text-destructive">
                        <Trash/> Supprimer l'utilisateur
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>

            <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Êtes-vous sûr de supprimer le compte
                            de {account.name} ?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Cette action est irréversible : ses données personnelles, documents et accès sont effacés. Le registre des anciens bénévoles garde 5 ans la trace de son adhésion et de ses signatures.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Annuler</AlertDialogCancel>
                        <Button
                            // One deletion per click: a second click used to send it again
                            disabled={deleting}
                            onClick={async () => {
                                setDeleting(true);
                                try {
                                    const res = await deleteUserAction(account.id);
                                    if (res.error) {
                                        toast.error(res.error);
                                        return;
                                    }
                                    setDeleteDialogOpen(false);
                                    setUsers(prev => prev.filter(user => user.id !== account.id));
                                    toast("Utilisateur supprimé");
                                    setDialogOpen(false);
                                } catch {
                                    toast.error("Le compte n'a pas pu être supprimé");
                                } finally {
                                    setDeleting(false);
                                }
                            }}
                            variant="destructive"
                        >
                            {deleting ? "Suppression…" : "Supprimer"}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
                <DialogContent className="sm:max-w-[425px] [&>*]:min-w-0">
                    <DialogHeader>
                        <DialogTitle>Modifier le rôle de {account.name}</DialogTitle>
                    </DialogHeader>
                    <Form {...form}>
                        <form onSubmit={form.handleSubmit(onSubmit)} className="grid min-w-0 gap-4">
                            <div className="grid min-w-0 gap-3">
                                <FormField
                                    control={form.control}
                                    name="roles"
                                    render={({field}) => (
                                        <FormItem className="flex min-w-0 flex-col">
                                            <FormLabel>Rôles</FormLabel>
                                            <Popover>
                                                <PopoverTrigger asChild>
                                                    <FormControl>
                                                        <Button
                                                            variant="outline"
                                                            role="combobox"
                                                            className={cn(
                                                                "w-full min-w-0 justify-between gap-2",
                                                                (!field.value || field.value.length === 0) && "text-muted-foreground"
                                                            )}
                                                        >
                                                            {/* Long role names: cut with an ellipsis, the whole list in the tooltip */}
                                                            {(() => {
                                                                const label = field.value && field.value.length > 0
                                                                ? availableRoles
                                                                    .filter((r) => (field.value as string[]).includes(r.name))
                                                                    .map((r) => r.name)
                                                                    .join(', ')
                                                                : "Aucun rôle (aucun accès)";
                                                                return <span className="min-w-0 truncate text-left" title={label}>{label}</span>;
                                                            })()}
                                                            <ChevronsUpDown className="shrink-0 opacity-50"/>
                                                        </Button>
                                                    </FormControl>
                                                </PopoverTrigger>
                                                <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-56 p-0">
                                                    <Command>
                                                        <CommandList>
                                                            <CommandGroup>
                                                                {availableRoles.map((role) => {
                                                                    const selected = ((field.value as string[]) || []).includes(role.name)
                                                                    return (
                                                                        <CommandItem
                                                                            value={role.name}
                                                                            key={role.id}
                                                                            onSelect={() => {
                                                                                const current = new Set((field.value as string[]) || [])
                                                                                if (current.has(role.name)) {
                                                                                    current.delete(role.name)
                                                                                } else {
                                                                                    current.add(role.name)
                                                                                }
                                                                                form.setValue("roles", Array.from(current) as any, {shouldDirty: true})
                                                                            }}
                                                                        >
                                                                            <span className="min-w-0 truncate" title={role.name}>{role.name}</span>
                                                                            <Check
                                                                                className={cn(
                                                                                    "ml-auto shrink-0",
                                                                                    selected ? "opacity-100" : "opacity-0"
                                                                                )}
                                                                            />
                                                                        </CommandItem>
                                                                    )
                                                                })}
                                                            </CommandGroup>
                                                        </CommandList>
                                                    </Command>
                                                </PopoverContent>
                                            </Popover>
                                            <FormMessage/>
                                        </FormItem>
                                    )}
                                />
                            </div>
                            <DialogFooter>
                                <DialogClose asChild>
                                    <Button variant="outline">Annuler</Button>
                                </DialogClose>
                                <Button type="submit" className="cursor-pointer">Enregistrer</Button>
                            </DialogFooter>
                        </form>
                    </Form>
                </DialogContent>
            </Dialog>


            <Dialog open={rejectDialogOpen} onOpenChange={setRejectDialogOpen}>
                <DialogContent className="sm:max-w-[425px]">
                    <DialogHeader>
                        <DialogTitle>Refuser le document</DialogTitle>
                        <DialogDescription>
                            Veuillez indiquer la raison du refus
                            pour {rejectType === 'idCard' ? "la pièce d'identité" : "le casier judiciaire"}.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="py-4">
                        <Label htmlFor="reject-reason" className="text-xs mb-2 block">Raison du
                            refus</Label>
                        <Textarea
                            id="reject-reason"
                            placeholder="Ex: Document expiré, illisible..."
                            value={rejectReasonText}
                            onChange={(e) => setRejectReasonText(e.target.value)}
                            rows={3}
                        />
                    </div>
                    <DialogFooter>
                        <Button variant="outline"
                                onClick={() => setRejectDialogOpen(false)}>Annuler</Button>
                        <Button
                            variant="destructive"
                            disabled={!rejectReasonText.trim()}
                            onClick={async () => {
                                if (rejectType) {
                                    // The file listed here: nothing is refused if another one was sent meanwhile
                                    const res = await rejectDocumentAction(account.id, rejectType, rejectReasonText,
                                        rejectType === 'idCard' ? account.idCardFileId : account.casierFileId);
                                    if (res?.error) {
                                        toast.error(res.error);
                                        return;
                                    }
                                    setUsers(prev => prev.map(u => u.id === account.id ? {
                                        ...u,
                                        [rejectType === 'idCard' ? 'idCardStatus' : 'casierStatus']: 'rejected',
                                        [rejectType === 'idCard' ? 'idCardRejectReason' : 'casierRejectReason']: rejectReasonText,
                                        documentsStatus: 'rejected'
                                    } : u));
                                    setRejectDialogOpen(false);
                                    router.refresh();
                                    toast.success("Document refusé");
                                }
                            }}
                        >
                            Refuser
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

/** The columns' names in the « Colonnes » menu */
const COLUMN_LABELS: Record<string, string> = {
    name: "Nom",
    username: "Pseudo",
    email: "E-mail",
    lastTicketTimestamp: "Dernière écoute",
    lastLoginAt: "Dernière connexion",
    role: "Rôles",
    documentsStatus: "Documents",
    signatures: "Signatures",
    lateness: "Retards",
};

export function UsersTable({data, availableRoles}: DataTableProps) {
    const [users, setUsers] = useState<DisplayAccount[]>(data);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [allRenewalAlertOpen, setAllRenewalAlertOpen] = useState(false);
    const [isInviting, setIsInviting] = useState(false);
    const [validationViewAccount, setValidationViewAccount] = useState<DisplayAccount | null>(null);
    const router = useRouter();
    // By name from the start: in database order an account could seem missing from the list
    const [sorting, setSorting] = React.useState<SortingState>([{id: "name", desc: false}]);
    const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>(
        []
    );
    const [columnVisibility, setColumnVisibility] =
        React.useState<VisibilityState>({});
    const [rowSelection, setRowSelection] = React.useState({});
    // Roles and activity: who to show (and so who can be selected)
    const [filter, setFilter] = useState<VolunteerFilter>({roles: [], activity: "all"});
    const [roleFilterOpen, setRoleFilterOpen] = useState(false);
    const [documentsFilterOpen, setDocumentsFilterOpen] = useState(false);
    const [signaturesFilterOpen, setSignaturesFilterOpen] = useState(false);
    const visibleUsers = React.useMemo(() => users.filter(u => matchesFilters(u, filter)), [users, filter]);
    // What each choice would show, given the other filters (as a spreadsheet's filter lists)
    const fileCounts = React.useMemo(() => {
        const documents = Object.fromEntries(DOCUMENT_STATES.map(s => [s.value, 0])) as Record<DocumentsState, number>;
        for (const u of users) if (matchesFilters(u, {...filter, documents: []})) documents[documentsStateOf(u)]++;
        const signatures = {done: 0, missing: 0};
        for (const u of users) if (matchesFilters(u, {...filter, signatures: "all"})) signatures[u.pendingSignatures?.length ? "missing" : "done"]++;
        const incomplete = users.filter(u => matchesFilters(u, {...filter, incomplete: false}) && !fileComplete(u)).length;
        return {documents, signatures, incomplete};
    }, [users, filter]);

    const getRoleIcon = (roleName: string) => {
        const role = availableRoles.find(r => r.name === roleName);
        const Icon = (Icons as any)[role?.icon || "Shield"] || Icons.Shield;
        return <Icon className="h-4 w-4" style={role?.color ? {color: role.color} : undefined}/>;
    };
    const roleLooks = React.useMemo(() => availableRoles.map(r => ({name: r.name, weight: r.weight ?? 0, color: r.color})), [availableRoles]);

    const columns: ColumnDef<DisplayAccount>[] = [
        {
            id: "select",
            header: ({table}) => (
                <Checkbox
                    checked={
                        table.getIsAllPageRowsSelected() ||
                        (table.getIsSomePageRowsSelected() && "indeterminate")
                    }
                    onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
                    aria-label="Sélectionner toute la page"
                />
            ),
            cell: ({row}) => (
                <Checkbox
                    checked={row.getIsSelected()}
                    onCheckedChange={(value) => row.toggleSelected(!!value)}
                    aria-label={`Sélectionner ${row.original.name}`}
                />
            ),
            enableSorting: false,
            enableHiding: false,
        },
        {
            accessorKey: "name",
            // French alphabetical order: "Écoutant" with the E, capitals or not
            sortingFn: (a, b) => String(a.original.name ?? "").localeCompare(String(b.original.name ?? ""), "fr", {sensitivity: "base"}),
            header: ({column}) => {
                return (
                    <Button
                        variant="ghost"
                        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
                    >
                        Nom
                        <ArrowUpDown/>
                    </Button>
                );
            },
            // In the colour of their highest coloured role, as on Discord
            cell: ({row}) => {
                const color = roleColorOf(row.original.role, roleLooks);
                return <div className={color ? "font-medium" : undefined} style={color ? {color} : undefined}>{row.getValue("name")}</div>;
            },
        },
        {
            accessorKey: "username",
            header: ({column}) => {
                return (
                    <Button
                        variant="ghost"
                        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
                    >
                        Pseudo
                        <ArrowUpDown/>
                    </Button>
                );
            },
            cell: ({row}) => <div>{row.getValue("username") || 'Non défini'}</div>,
        },
        {
            accessorKey: "email",
            header: "Email",
            cell: ({row}) => <div className="lowercase">{row.getValue("email")}</div>,
        },
        {
            accessorKey: "lastTicketTimestamp",
            header: ({column}) => {
                return (
                    <Button
                        variant="ghost"
                        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
                    >
                        Dernière écoute
                        <ArrowUpDown/>
                    </Button>
                );
            },
            cell: ({row}) =>
                <div>{row.getValue("lastTicketTimestamp") == 0 ? "Jamais" : new Date(row.getValue("lastTicketTimestamp")).toLocaleDateString('fr-FR')}</div>,
        },
        {
            accessorKey: "lastLoginAt",
            sortUndefined: "last",
            header: ({column}) => (
                <Button variant="ghost" onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}>
                    Dernière connexion
                    <ArrowUpDown/>
                </Button>
            ),
            cell: ({row}) => {
                const at = row.original.lastLoginAt;
                const reminded = row.original.lastReminderAt;
                return (
                    <div className="flex flex-col">
                        {row.original.neverSignedIn
                            ? <span className="flex justify-center"><InvitationBadge who={row.original.neverSignedIn}/></span>
                            : <span>{at ? new Date(at).toLocaleDateString('fr-FR') : "Inconnue"}</span>}
                        {reminded && <span className="text-xs text-muted-foreground">Relancé le {new Date(reminded).toLocaleDateString('fr-FR')}</span>}
                    </div>
                );
            },
        },
        {
            accessorKey: "role",
            // Filtered from its head, as in a spreadsheet
            header: () => (
                <div className="flex justify-center">
                    <RoleColumnFilter roles={availableRoles} value={filter} onChange={setFilter} icon={getRoleIcon}
                                      open={roleFilterOpen} onOpenChange={setRoleFilterOpen}/>
                </div>
            ),
            cell: ({row}) => {
                const roles = visibleRoles(String(row.getValue("role") || ""));
                return (
                    <div className="flex items-center justify-center gap-2">
                        {roles.map((r, idx) => {
                            const color = availableRoles.find(a => a.name === r)?.color;
                            return (
                                // The role on hover (or focus): its icon, name and colour
                                <HoverCard key={r + idx} openDelay={150} closeDelay={50}>
                                    <HoverCardTrigger asChild>
                                        <span tabIndex={0} aria-label={r}
                                              className="inline-flex items-center justify-center rounded-md bg-muted px-1.5 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                            {getRoleIcon(r)}
                                        </span>
                                    </HoverCardTrigger>
                                    <HoverCardContent side="top" className="w-auto max-w-64 p-3">
                                        <div className="flex items-center gap-2">
                                            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md"
                                                  style={{backgroundColor: color ? `${color}26` : undefined}}>
                                                {getRoleIcon(r)}
                                            </span>
                                            <span className="font-semibold" style={color ? {color} : undefined}>{r}</span>
                                        </div>
                                        {color && (
                                            <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                                                <span aria-hidden className="h-3 w-3 rounded-full" style={{backgroundColor: color}}/>
                                                Couleur {color}
                                            </p>
                                        )}
                                    </HoverCardContent>
                                </HoverCard>
                            );
                        })}
                    </div>
                );
            },
        },
        {
            accessorKey: "documentsStatus",
            header: () => (
                <DocumentsColumnFilter value={filter} onChange={setFilter} counts={fileCounts.documents}
                                       open={documentsFilterOpen} onOpenChange={setDocumentsFilterOpen}/>
            ),
            cell: ({row}) => {
                const status = row.getValue("documentsStatus") as string;
                const user = row.original;

                if (status === 'validated') {
                    return (
                        <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200 gap-1">
                            <FileCheck size={14}/> Validé
                        </Badge>
                    );
                }
                if (status === 'submitted') {
                    return (
                        <div className="relative inline-block">
                            <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 gap-1">
                                <FileClock size={14}/> Envoyé
                            </Badge>
                            <span className="absolute -top-1 -right-1 flex h-3 w-3">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                                <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500"></span>
                            </span>
                        </div>
                    );
                }
                if (status === 'rejected') {
                    return (
                        <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200 gap-1">
                            <FileX size={14}/> Refusé
                        </Badge>
                    );
                }
                return (
                    <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200 dark:bg-gray-900 dark:text-gray-300 dark:border-gray-700 gap-1">
                        <FileX size={14}/> Manquant
                    </Badge>
                );
            },
        },
        {
            // The privacy notice and the documents in force: what is still to sign
            id: "signatures",
            accessorFn: (u) => u.pendingSignatures?.length ?? 0,
            header: () => (
                <SignaturesColumnFilter value={filter} onChange={setFilter} counts={fileCounts.signatures}
                                        open={signaturesFilterOpen} onOpenChange={setSignaturesFilterOpen}/>
            ),
            cell: ({row}) => {
                const pending = row.original.pendingSignatures ?? [];
                const last = row.original.lastSignedAt;
                if (!pending.length) {
                    return (
                        <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200 gap-1"
                               title={last ? `Dernière signature le ${new Date(last).toLocaleDateString("fr-FR")}` : undefined}>
                            <FileCheck size={14}/> À jour
                        </Badge>
                    );
                }
                return (
                    <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 gap-1"
                           title={`À signer : ${pending.join(", ")}`}>
                        <FileSignature size={14}/> {pending.length} à signer
                        <span className="sr-only"> : {pending.join(", ")}</span>
                    </Badge>
                );
            },
        },
        {
            // Lateness on permanences, 12 months (#40)
            id: "lateness",
            accessorFn: (u) => latenessCount(u.lateness),
            header: ({column}) => (
                <Button variant="ghost" onClick={() => column.toggleSorting(column.getIsSorted() !== "desc")}>
                    Retards
                    <ArrowUpDown/>
                </Button>
            ),
            cell: ({row}) => (
                <LatenessCell name={row.original.name} lateness={row.original.lateness ?? []}
                              onChange={lateness => setUsers(prev => prev.map(u => (u.id === row.original.id ? {...u, lateness} : u)))}/>
            ),
        },
        {
            id: "actions",
            enableHiding: false,
            cell: ({row}) => (
                <UserActionsCell
                    account={row.original}
                    availableRoles={availableRoles}
                    setUsers={setUsers}
                    setDialogOpen={setDialogOpen}
                    setValidationViewAccount={setValidationViewAccount}
                />
            ),
        },
    ];

    const table = useReactTable({
        data: visibleUsers,
        columns,
        // Selection follows the account, not its row number, while filters change the list
        getRowId: (row) => row.id,
        onSortingChange: setSorting,
        onColumnFiltersChange: setColumnFilters,
        getCoreRowModel: getCoreRowModel(),
        getPaginationRowModel: getPaginationRowModel(),
        initialState: {pagination: {pageIndex: 0, pageSize: 25}},
        getSortedRowModel: getSortedRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
        onColumnVisibilityChange: setColumnVisibility,
        onRowSelectionChange: setRowSelection,
        state: {
            sorting,
            columnFilters,
            columnVisibility,
            rowSelection,
        },
    });

    const form = useForm<z.infer<typeof FormSchema>>({
        resolver: zodResolver(FormSchema),
        defaultValues: {
            name: "",
            email: "",
            roles: [],
            requestMembership: true,
        },
    });

    async function onSubmit(formData: z.infer<typeof FormSchema>) {
        if (isInviting) return;
        setIsInviting(true);

        try {
            const result = await inviteUserAction(formData);

            if (result.error) {
                toast.error("Erreur lors de l'invitation", {
                    description: result.error
                });
                return;
            }

            const userData = result.user!;

            if (!result.invitation || result.invitation.sendError) {
                toast.error("Compte créé, mais l'e-mail n'est pas parti", {
                    description: `Vérifiez l'adresse ${formData.email}, puis renvoyez l'invitation depuis « Invitations ».`
                });
            } else {
                toast.success("Invitation envoyée", {
                    description: `Un email a été envoyé à ${formData.email} pour configurer son mot de passe.`
                });
            }

            setUsers((prev) => [
                ...prev,
                {
                    id: userData.id,
                    name: userData.name,
                    email: userData.email,
                    role: (userData.role as string),
                    lastTicketTimestamp: 0,
                    neverSignedIn: {hasAccess: false, invitation: result.invitation ?? null},
                },
            ]);

            setDialogOpen(false);
            form.reset();
        } catch (e) {
            console.error(e);
            toast.error("Une erreur inattendue est survenue");
        } finally {
            setIsInviting(false);
        }
    }

    return (
        <div className="w-full">
            <div className="flex flex-wrap items-center py-4 justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                    <Input
                        placeholder="Rechercher par nom..."
                        value={(table.getColumn("name")?.getFilterValue() as string) ?? ""}
                        onChange={(event) =>
                            table.getColumn("name")?.setFilterValue(event.target.value)
                        }
                        className="max-w-sm"
                    />
                    <VolunteerFilters value={filter} onChange={setFilter} incompleteCount={fileCounts.incomplete}/>
                    {/* The roles' filter lives in its column: still shown here when that column is hidden */}
                    {filter.roles.length > 0 && columnVisibility.role === false && (
                        <Button variant="secondary" onClick={() => setFilter(f => ({...f, roles: []}))}>
                            Filtre sur les rôles <X/>
                        </Button>
                    )}
                </div>
                <div className="flex flex-wrap items-end gap-3">
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="outline" className="ml-auto">
                                Colonnes <ChevronDown/>
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            {table
                                .getAllColumns()
                                .filter((column) => column.getCanHide())
                                .map((column) => {
                                    return (
                                        <DropdownMenuCheckboxItem
                                            key={column.id}
                                            checked={column.getIsVisible()}
                                            onCheckedChange={(value) =>
                                                column.toggleVisibility(!!value)
                                            }
                                        >
                                            {COLUMN_LABELS[column.id] ?? column.id}
                                        </DropdownMenuCheckboxItem>
                                    );
                                })}
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <Button
                        variant="outline"
                        size="sm"
                        className="h-9 gap-1 text-amber-800 border-amber-300 hover:bg-amber-50 dark:text-amber-300 dark:border-amber-700 dark:hover:bg-amber-950"
                        onClick={() => setAllRenewalAlertOpen(true)}
                    >
                        <FileClock size={16}/> Renouvellement général
                    </Button>

                    <AlertDialog open={allRenewalAlertOpen} onOpenChange={setAllRenewalAlertOpen}>
                        <AlertDialogContent>
                            <AlertDialogHeader>
                                <AlertDialogTitle>Demander le renouvellement général ?</AlertDialogTitle>
                                <AlertDialogDescription>
                                    Êtes-vous sûr de vouloir demander le renouvellement des documents pour TOUS les
                                    utilisateurs (hors administrateurs) ?
                                    Cette action obligera chaque bénévole à soumettre de nouveaux documents à leur
                                    prochaine connexion (après le délai de grâce de 2 semaines).
                                </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel>Annuler</AlertDialogCancel>
                                <AlertDialogAction
                                    className="bg-amber-600 hover:bg-amber-700"
                                    onClick={async () => {
                                        toast.promise(requestAllRenewalAction(), {
                                            loading: 'Demande de renouvellement général...',
                                            success: () => {
                                                router.refresh();
                                                return 'Renouvellement demandé pour tous';
                                            },
                                            error: 'Erreur lors de la demande'
                                        });
                                    }}
                                >
                                    Confirmer
                                </AlertDialogAction>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                    <MemberDocumentsDialog volunteers={users.length}/>
                    <InvitationsDialog users={users} onSent={sent => setUsers(prev => prev.map(u => {
                        const invitation = sent.get(u.id);
                        return invitation ? {...u, neverSignedIn: {hasAccess: !!u.neverSignedIn?.hasAccess, invitation}} : u;
                    }))}/>
                    <MembershipRegisterDialog/>
                    <BulkInviteDialog roles={availableRoles} onInvited={(accounts) => setUsers(prev => [...prev, ...accounts])}/>
                    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                        <DialogTrigger asChild>
                            <Button variant="outline" size="icon" title="Inviter un utilisateur">
                                <UserPlus/>
                            </Button>
                        </DialogTrigger>
                        <DialogContent className="sm:max-w-[425px] [&>*]:min-w-0">
                            <DialogHeader>
                                <DialogTitle>Inviter un utilisateur</DialogTitle>
                                <DialogDescription>
                                    L'utilisateur recevra un email pour configurer son mot de passe et accéder à la
                                    plateforme.
                                </DialogDescription>
                            </DialogHeader>
                            <Form {...form}>
                                <form onSubmit={form.handleSubmit(onSubmit)} className="grid min-w-0 gap-4">
                                    <div className="grid gap-3">
                                        <FormField
                                            control={form.control}
                                            name="name"
                                            render={({field}) => (
                                                <FormItem>
                                                    <FormLabel>Prénom et nom</FormLabel>
                                                    <FormControl>
                                                        <Input placeholder="Prénom et nom" {...field} />
                                                    </FormControl>
                                                    <FormMessage/>
                                                </FormItem>
                                            )}
                                        />
                                    </div>
                                    <div className="grid gap-3">
                                        <FormField
                                            control={form.control}
                                            name="email"
                                            render={({field}) => (
                                                <FormItem>
                                                    <FormLabel>Email</FormLabel>
                                                    <FormControl>
                                                        <Input placeholder="Email" {...field} type="email"/>
                                                    </FormControl>
                                                    <FormMessage/>
                                                </FormItem>
                                            )}
                                        />
                                    </div>
                                    <div className="grid min-w-0 gap-3">
                                        <FormField
                                            control={form.control}
                                            name="roles"
                                            render={({field}) => (
                                                <FormItem className="flex min-w-0 flex-col">
                                                    <FormLabel>Rôles</FormLabel>
                                                    <Popover>
                                                        <PopoverTrigger asChild>
                                                            <FormControl>
                                                                <Button
                                                                    variant="outline"
                                                                    role="combobox"
                                                                    className={cn(
                                                                        "w-full min-w-0 justify-between gap-2",
                                                                        (!field.value || (field.value as string[]).length === 0) && "text-muted-foreground"
                                                                    )}
                                                                >
                                                                    {/* Long role names: cut with an ellipsis, the whole list in the tooltip */}
                                                                    {(() => {
                                                                        const label = field.value && (field.value as string[]).length > 0
                                                                        ? availableRoles
                                                                            .filter((r) => ((field.value as string[]) || []).includes(r.name))
                                                                            .map((r) => r.name)
                                                                            .join(', ')
                                                                        : "Aucun rôle (aucun accès)";
                                                                        return <span className="min-w-0 truncate text-left" title={label}>{label}</span>;
                                                                    })()}
                                                                    <ChevronsUpDown className="shrink-0 opacity-50"/>
                                                                </Button>
                                                            </FormControl>
                                                        </PopoverTrigger>
                                                        <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-56 p-0">
                                                            <Command>
                                                                <CommandList>
                                                                    <CommandGroup>
                                                                        {availableRoles.map((role) => {
                                                                            const selected = ((field.value as string[]) || []).includes(role.name)
                                                                            return (
                                                                                <CommandItem
                                                                                    value={role.name}
                                                                                    key={role.id}
                                                                                    onSelect={() => {
                                                                                        const current = new Set((field.value as string[]) || [])
                                                                                        if (current.has(role.name)) {
                                                                                            current.delete(role.name)
                                                                                        } else {
                                                                                            current.add(role.name)
                                                                                        }
                                                                                        form.setValue("roles", Array.from(current) as any, {shouldDirty: true})
                                                                                    }}
                                                                                >
                                                                                    <span className="min-w-0 truncate" title={role.name}>{role.name}</span>
                                                                                    <Check
                                                                                        className={cn(
                                                                                            "ml-auto shrink-0",
                                                                                            selected ? "opacity-100" : "opacity-0"
                                                                                        )}
                                                                                    />
                                                                                </CommandItem>
                                                                            )
                                                                        })}
                                                                    </CommandGroup>
                                                                </CommandList>
                                                            </Command>
                                                        </PopoverContent>
                                                    </Popover>
                                                    <FormMessage/>
                                                </FormItem>
                                            )}
                                        />
                                    </div>
                                    <FormField
                                        control={form.control}
                                        name="requestMembership"
                                        render={({field}) => (
                                            <FormItem className="flex flex-row items-start gap-3 rounded-md border p-3">
                                                <FormControl>
                                                    <Checkbox
                                                        checked={field.value}
                                                        onCheckedChange={(checked) => field.onChange(checked === true)}
                                                    />
                                                </FormControl>
                                                <div className="grid gap-1 leading-snug">
                                                    <FormLabel>Demander l&apos;adhésion</FormLabel>
                                                    <p className="text-sm text-muted-foreground">
                                                        À sa première connexion, le bénévole envoie ses informations, sa pièce
                                                        d&apos;identité et son casier judiciaire, puis attend leur validation.
                                                        Décochez si son adhésion est déjà complète.
                                                    </p>
                                                </div>
                                            </FormItem>
                                        )}
                                    />
                                    <DialogFooter>
                                        <DialogClose asChild>
                                            <Button variant="outline">Annuler</Button>
                                        </DialogClose>
                                        <Button type="submit" className="cursor-pointer" disabled={isInviting}>
                                            {isInviting ? "Invitation en cours..." : "Inviter"}
                                        </Button>
                                    </DialogFooter>
                                </form>
                            </Form>
                        </DialogContent>
                    </Dialog>
                </div>
            </div>
            <BulkActions
                selected={table.getSelectedRowModel().rows.map(r => r.original)}
                onClear={() => setRowSelection({})}
                remind={sendInactivityReminderAction}
                remindFile={sendFileReminderAction}
                remove={deleteUsersAction}
                onReminded={(ids, at) => setUsers(prev => prev.map(u => ids.includes(u.id) ? {...u, lastReminderAt: at} : u))}
                onRemoved={(ids) => {
                    setUsers(prev => prev.filter(u => !ids.includes(u.id)));
                    setRowSelection({});
                }}
            />
            {/* Phones: one card per volunteer, where the table showed little more than names */}
            <ul className="space-y-3 md:hidden" aria-label="Bénévoles">
                {table.getRowModel().rows.map(row => {
                    const cells = row.getVisibleCells();
                    const cell = (id: string) => {
                        const c = cells.find(x => x.column.id === id);
                        return c && flexRender(c.column.columnDef.cell, c.getContext());
                    };
                    return (
                        <li key={row.id} data-state={row.getIsSelected() ? "selected" : undefined}
                            className="rounded-xl border bg-card p-3 data-[state=selected]:border-primary data-[state=selected]:bg-primary/10">
                            <div className="flex items-center gap-3">
                                {cell("select")}
                                <div className="min-w-0 flex-1">
                                    <div className="truncate text-base">{cell("name")}</div>
                                    {columnVisibility.email !== false && <p className="truncate text-sm text-muted-foreground">{row.original.email}</p>}
                                </div>
                                {cell("actions")}
                            </div>
                            <dl className="mt-3 grid gap-2 border-t pt-3 text-sm">
                                {cells.filter(c => !["select", "name", "email", "actions"].includes(c.column.id)).map(c => (
                                    <div key={c.id} className="flex min-w-0 items-center justify-between gap-3">
                                        <dt className="shrink-0 text-muted-foreground">{COLUMN_LABELS[c.column.id] ?? c.column.id}</dt>
                                        <dd className="min-w-0 text-right">{flexRender(c.column.columnDef.cell, c.getContext())}</dd>
                                    </div>
                                ))}
                            </dl>
                        </li>
                    );
                })}
                {!table.getRowModel().rows.length && <li className="rounded-xl border p-8 text-center text-sm">Aucun résultat</li>}
            </ul>
            <div className="hidden rounded-md border md:block">
                <Table>
                    <TableHeader>
                        {table.getHeaderGroups().map((headerGroup) => (
                            <TableRow key={headerGroup.id}>
                                {headerGroup.headers.map((header) => {
                                    return (
                                        <TableHead key={header.id} className="text-center">
                                            {header.isPlaceholder
                                                ? null
                                                : flexRender(
                                                    header.column.columnDef.header,
                                                    header.getContext()
                                                )}
                                        </TableHead>
                                    );
                                })}
                            </TableRow>
                        ))}
                    </TableHeader>
                    <TableBody>
                        {table.getRowModel().rows?.length ? (
                            table.getRowModel().rows.map((row) => (
                                <TableRow
                                    key={row.id}
                                    data-state={row.getIsSelected() && "selected"}
                                    className="hover:shadow-sm hover:-translate-y-[1px] transition-shadow"
                                >
                                    {row.getVisibleCells().map((cell) => (
                                        <TableCell key={cell.id}>
                                            {flexRender(
                                                cell.column.columnDef.cell,
                                                cell.getContext()
                                            )}
                                        </TableCell>
                                    ))}
                                </TableRow>
                            ))
                        ) : (
                            <TableRow>
                                <TableCell
                                    colSpan={columns.length}
                                    className="h-24 text-center"
                                >
                                    Aucun résultat
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </div>
            <div className="flex items-center justify-end space-x-2 py-4">
                <div className="text-muted-foreground flex-1 text-sm">
                    {table.getFilteredSelectedRowModel().rows.length} lignes sélectionnée(s)
                    sur {table.getFilteredRowModel().rows.length}
                </div>
                {table.getPageCount() > 1 && (
                    <span className="text-muted-foreground text-sm">
                        Page {table.getState().pagination.pageIndex + 1} sur {table.getPageCount()}
                    </span>
                )}
                <div className="space-x-2">
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => table.previousPage()}
                        disabled={!table.getCanPreviousPage()}
                    >
                        Précédent
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => table.nextPage()}
                        disabled={!table.getCanNextPage()}
                    >
                        Suivant
                    </Button>
                </div>
            </div>
            {validationViewAccount && (
                <AdminValidationView
                    account={validationViewAccount}
                    onClose={() => setValidationViewAccount(null)}
                    onUpdate={(updated) => {
                        setUsers(prev => prev.map(u => u.id === updated.id ? updated : u));
                    }}
                />
            )}
        </div>
    );
}
