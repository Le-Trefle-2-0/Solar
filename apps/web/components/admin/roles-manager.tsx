"use client";

import {apiFetch} from "@/lib/api";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {useEffect, useRef, useState} from "react";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Switch} from "@/components/ui/switch";
import * as Icons from "lucide-react";
import {Crown, GripVertical, Lock, Plus, RotateCcw, Shield, Trash2} from "lucide-react";
import {useFitToScreen} from "@/hooks/use-fit-to-screen";
import {IconPicker} from "@/components/ui/icon-picker";
import {ALL_PERMISSIONS, PERMISSION_METADATA} from "@/lib/permissions";
import {toast} from "sonner";

interface Role {
    id: string;
    name: string;
    permissions: string; // JSON
    weight: number;
    icon?: string;
    /** Colour of its members' names (#rrggbb), or none */
    color?: string | null;
}

/**
 * A few colours to choose from, any other with the picker or its hex code. Each one, as the bold
 * text of a name, has at least 3:1 contrast on the light theme's backgrounds (#f6f6f6, white) and
 * the dark theme's (#202020, #2a2a2a).
 */
const ROLE_COLORS: {hex: string; name: string}[] = [
    {hex: "#e5484d", name: "Rouge"},
    {hex: "#e8590c", name: "Orange"},
    {hex: "#b07d00", name: "Or"},
    {hex: "#2f9e6e", name: "Vert"},
    {hex: "#0d9488", name: "Turquoise"},
    {hex: "#4c8bf5", name: "Bleu"},
    {hex: "#8e6cf0", name: "Violet"},
    {hex: "#d6409f", name: "Rose"},
    {hex: "#868e96", name: "Gris"},
];
const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;

/** "#abc", "ABCDEF"… as "#aabbcc"; null when it is not a colour. */
function normalizeHex(value: string): string | null {
    const match = HEX.exec(value.trim());
    if (!match) return null;
    const digits = match[1].length === 3 ? match[1].split("").map(d => d + d).join("") : match[1];
    return `#${digits.toLowerCase()}`;
}

/** Any colour as its hex code: saved once it is a valid one, put back as it was otherwise. */
function HexColorField({value, onChange}: {value: string | null; onChange: (color: string) => void}) {
    const [draft, setDraft] = useState(value ?? "");
    const [focused, setFocused] = useState(false);
    const shown = focused ? draft : (value ?? "");
    const invalid = focused && draft.trim() !== "" && !normalizeHex(draft);
    return (
        <div className="flex items-center gap-2">
            <Label htmlFor="role-color-hex" className="sr-only">Code hexadécimal</Label>
            <Input id="role-color-hex" value={shown} placeholder="#rrggbb" maxLength={7} spellCheck={false}
                   autoComplete="off" aria-invalid={invalid} aria-describedby={invalid ? "role-color-hex-error" : undefined}
                   className="h-8 w-28 font-mono text-sm"
                   onFocus={() => { setDraft(value ?? ""); setFocused(true); }}
                   onBlur={() => setFocused(false)}
                   onChange={(e) => {
                       setDraft(e.target.value);
                       const color = normalizeHex(e.target.value);
                       if (color && color !== value) onChange(color);
                   }}
                   onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}/>
            {invalid && <span id="role-color-hex-error" className="text-xs text-destructive">Format #rrggbb</span>}
        </div>
    );
}

interface Me {
    isOwner: boolean;
    /** Weight of the caller's highest role; null for the owner or without any role. */
    rank: number | null;
    permissions: string[];
}

/** The default role: always present, no permission, cannot be renamed or deleted. */
const DEFAULT_ROLE = "none";

// Grouped by the categories of the permission catalogue (Better Auth's own statements are not role permissions)
const CATEGORIZED_PERMISSIONS = ALL_PERMISSIONS.reduce((acc, id) => {
    const meta = PERMISSION_METADATA[id];
    (acc[meta.category] ??= []).push({id, label: meta.label, description: meta.description});
    return acc;
}, {} as Record<string, { id: string, label: string, description: string }[]>);

const parsePerms = (json?: string): string[] => {
    try {
        const parsed = JSON.parse(json || "[]");
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

export function RolesManager() {
    const [confirm, confirmDialog] = useConfirm();
    const [roles, setRoles] = useState<Role[]>([]);
    const gridRef = useRef<HTMLDivElement>(null);
    const [me, setMe] = useState<Me | null>(null);
    const [loading, setLoading] = useState(true);
    useFitToScreen(gridRef, {ready: !loading});
    const [editingRole, setEditingRole] = useState<Partial<Role> | null>(null);
    const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
    const debounceTimeout = useRef<NodeJS.Timeout | null>(null);

    // Same rules as the API (roleAssignment.ts): roles strictly below your rank, permissions you hold.
    const canManage = (role: Partial<Role> | null | undefined) =>
        !!me && !!role && (me.isOwner || (me.rank !== null && (role.weight ?? 0) < me.rank));
    const holds = (perm: string) => !!me && (me.permissions.includes("admin.sudo") || me.permissions.includes(perm));
    const canEditRoles = holds("roles.manage");

    const fetchRoles = async (keepSelection = true) => {
        try {
            const res = await apiFetch("/v1/admin/roles");
            if (res.roles) {
                const sortedRoles: Role[] = [...res.roles].sort((a, b) => b.weight - a.weight);
                setRoles(sortedRoles);
                setMe(res.me ?? null);
                setEditingRole(prev => {
                    if (keepSelection && prev?.id) {
                        return sortedRoles.find(r => r.id === prev.id) ?? sortedRoles[sortedRoles.length - 1] ?? null;
                    }
                    return sortedRoles[sortedRoles.length - 1] ?? null;
                });
            }
        } catch {
            toast.error("Erreur lors de la récupération des rôles");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchRoles(false);
    }, []);

    const handleSave = async (role: Partial<Role>) => {
        if (!role?.name) return;
        try {
            const res = await apiFetch("/v1/admin/roles", {
                method: "POST",
                body: JSON.stringify({
                    id: (role.id?.startsWith("new-") ? undefined : role.id),
                    name: role.name,
                    permissions: role.permissions || "[]",
                    weight: role.weight ?? 0,
                    icon: role.icon,
                    color: role.color ?? null,
                })
            });

            if (role.id?.startsWith("new-") && res.role?.id) {
                setEditingRole(prev => prev ? {...prev, id: res.role.id} : null);
                setRoles(prev => prev.map(r => r.id === role.id ? res.role : r));
            }
        } catch (error: any) {
            // The API refused (hierarchy, permission not held, duplicate name...): show why and reload the truth
            toast.error(error.message || "Erreur lors de l'enregistrement");
            if (!role.id?.startsWith("new-")) fetchRoles();
        }
    };

    const updateRolesOrder = async (newRoles: Role[]) => {
        // Only the roles below your rank can move; their existing weights are redistributed by the API
        const ids = newRoles.filter(r => canManage(r)).map(r => r.id).filter(id => !id.startsWith("new-"));
        try {
            await apiFetch("/v1/admin/roles/reorder", {method: "POST", body: JSON.stringify({ids})});
        } catch (error: any) {
            toast.error(error.message || "Erreur lors de la mise à jour de l'ordre");
        }
        fetchRoles();
    };

    const onDragStart = (e: React.DragEvent, index: number) => {
        if (!canEditRoles || !canManage(roles[index])) {
            e.preventDefault();
            return;
        }
        setDraggedIndex(index);
        e.dataTransfer.effectAllowed = "move";
    };

    const onDragOver = (e: React.DragEvent, index: number) => {
        e.preventDefault();
        // Never drop above or among roles you cannot manage
        if (draggedIndex === null || draggedIndex === index || !canManage(roles[index])) return;

        const newRoles = [...roles];
        const [movedRole] = newRoles.splice(draggedIndex, 1);
        newRoles.splice(index, 0, movedRole);
        setDraggedIndex(index);
        setRoles(newRoles);
    };

    /** Keyboard alternative to dragging (Alt + ↑ / ↓ on the role): one place up (-1) or down (+1). */
    const moveRole = (index: number, step: -1 | 1) => {
        const target = index + step;
        if (target < 0 || target >= roles.length || !canManage(roles[index]) || !canManage(roles[target])) return;
        const newRoles = [...roles];
        [newRoles[index], newRoles[target]] = [newRoles[target], newRoles[index]];
        setRoles(newRoles);
        updateRolesOrder(newRoles);
    };

    const onDragEnd = () => {
        if (draggedIndex !== null) {
            updateRolesOrder(roles);
        }
        setDraggedIndex(null);
    };

    const handleDelete = async (id: string) => {
        if (!await confirm({
            title: "Supprimer ce rôle ?",
            description: "Les membres qui l'ont le perdront.",
            action: "Supprimer",
            destructive: true,
        })) return;
        if (id.startsWith("new-")) {
            setRoles(prev => prev.filter(r => r.id !== id));
            setEditingRole(null);
            return;
        }
        try {
            await apiFetch(`/v1/admin/roles/${id}`, {method: "DELETE"});
            toast.success("Rôle supprimé");
            fetchRoles(false);
        } catch (error: any) {
            toast.error(error.message || "Erreur lors de la suppression");
        }
    };

    const handleReset = async () => {
        if (!await confirm({
            title: "Rétablir la configuration par défaut des rôles ?",
            description: "Les rôles par défaut retrouvent leur nom, leur ordre, leur icône et leurs permissions. " +
                "Tous les autres rôles sont supprimés et retirés de leurs membres. " +
                "Les membres gardent les rôles par défaut qu'ils ont déjà.",
            action: "Rétablir",
            destructive: true,
        })) return;
        try {
            await apiFetch("/v1/admin/roles/reset", {method: "POST"});
            toast.success("Rôles réinitialisés");
            fetchRoles(false);
        } catch (error: any) {
            toast.error(error.message || "Erreur lors de la réinitialisation");
        }
    };

    const togglePermission = (permId: string) => {
        if (!editingRole) return;
        const currentPerms = parsePerms(editingRole.permissions);
        const newPerms = currentPerms.includes(permId)
            ? currentPerms.filter(p => p !== permId)
            : [...currentPerms, permId];
        const updatedRole = {...editingRole, permissions: JSON.stringify(newPerms)};
        setEditingRole(updatedRole);
        setRoles(prev => prev.map(r => r.id === editingRole.id ? {...r, permissions: updatedRole.permissions} : r));
        handleSave(updatedRole);
    };

    const handleNameChange = (name: string) => {
        if (!editingRole) return;
        const updatedRole = {...editingRole, name};
        setEditingRole(updatedRole);
        setRoles(prev => prev.map(r => r.id === editingRole.id ? {...r, name} : r));

        if (debounceTimeout.current) clearTimeout(debounceTimeout.current);
        debounceTimeout.current = setTimeout(() => {
            handleSave(updatedRole);
        }, 1000);
    };

    const handleIconChange = (icon: string) => {
        if (!editingRole) return;
        const updatedRole = {...editingRole, icon};
        setEditingRole(updatedRole);
        setRoles(prev => prev.map(r => r.id === editingRole.id ? {...r, icon} : r));
        handleSave(updatedRole);
    };

    const handleColorChange = (color: string | null) => {
        if (!editingRole) return;
        const updatedRole = {...editingRole, color};
        setEditingRole(updatedRole);
        setRoles(prev => prev.map(r => r.id === editingRole.id ? {...r, color} : r));
        if (debounceTimeout.current) clearTimeout(debounceTimeout.current);
        // The picker sends a value at each move: saved once it settles
        debounceTimeout.current = setTimeout(() => handleSave(updatedRole), 400);
    };

    const createRole = () => {
        if (!me) return;
        // New roles go just below the creator (owner: on top)
        const top = roles.length ? Math.max(...roles.map(r => r.weight)) : 0;
        const weight = me.isOwner || me.rank === null ? top + 10 : me.rank - 1;
        let name = "nouveau rôle";
        for (let i = 2; roles.some(r => r.name === name); i++) name = `nouveau rôle ${i}`;
        const newRole: Role = {id: "new-" + Date.now(), name, permissions: "[]", weight, icon: "Shield"};
        setRoles(prev => [...prev, newRole].sort((a, b) => b.weight - a.weight));
        setEditingRole(newRole);
        handleSave(newRole);
    };

    const renderRoleIcon = (role: Role) => {
        const Icon = (Icons as any)[role.icon || "Shield"] || Shield;
        return <Icon className={`h-4 w-4 ${canManage(role) ? 'text-primary' : 'text-muted-foreground'}`}
                     style={role.color ? {color: role.color} : undefined}/>;
    };

    if (loading) return <div>Chargement...</div>;

    const editable = canEditRoles && canManage(editingRole);
    const isDefault = editingRole?.name === DEFAULT_ROLE && !editingRole?.id?.startsWith("new-");
    const editingPerms = parsePerms(editingRole?.permissions);

    return (
        /* On a computer the page fits the screen: each card takes at most the height left under the titles
            and scrolls on its own, so the roles stay in view while going down the permissions */
        <div ref={gridRef} className="grid grid-cols-1 md:grid-cols-3 md:items-start gap-6">
            {confirmDialog}
            <Card className="md:col-span-1 flex flex-col md:max-h-[var(--fit-height,calc(100dvh-2rem))]">
                <CardHeader>
                    <div className="flex items-center justify-between">
                        <CardTitle>Rôles</CardTitle>
                        <div className="flex items-center gap-2">
                            {me?.isOwner && (
                                <Button size="sm" variant="outline" onClick={handleReset}
                                        title="Rétablir les rôles par défaut">
                                    <RotateCcw className="h-4 w-4 mr-2"/> Réinitialiser
                                </Button>
                            )}
                            {canEditRoles && (
                                <Button size="sm" onClick={createRole}>
                                    <Plus className="h-4 w-4 mr-2"/> Nouveau
                                </Button>
                            )}
                        </div>
                    </div>
                    <CardDescription>
                        Du plus haut au plus bas. Vous pouvez modifier, déplacer et supprimer les rôles placés
                        sous votre rôle le plus haut.
                    </CardDescription>
                    {me?.isOwner && (
                        <p className="flex items-center gap-2 text-xs text-muted-foreground pt-1">
                            <Crown className="h-3.5 w-3.5 text-amber-500"/>
                            Propriétaire : vous êtes au-dessus de tous les rôles.
                        </p>
                    )}
                </CardHeader>
                <CardContent className="md:min-h-0 md:overflow-y-auto">
                    <div className="space-y-4">
                        {roles.map((role, index) => {
                            const manageable = canEditRoles && canManage(role);
                            return (
                                <div
                                    key={role.id}
                                    draggable={manageable}
                                    onDragStart={(e) => onDragStart(e, index)}
                                    onDragOver={(e) => onDragOver(e, index)}
                                    onDragEnd={onDragEnd}
                                    className={`flex items-center justify-between p-3 rounded-lg border transition-all cursor-pointer select-none ${editingRole?.id === role.id ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'hover:bg-muted'} ${draggedIndex === index ? 'opacity-40 border-primary border-dashed' : ''}`}
                                    onClick={() => setEditingRole({...role})}
                                >
                                    {/* The row's button: opens the role, with the keyboard too */}
                                    <button type="button"
                                            className="flex flex-1 min-w-0 items-center gap-3 text-left rounded-md"
                                            aria-pressed={editingRole?.id === role.id}
                                            onKeyDown={(e) => {
                                                if (!manageable || !e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                                                e.preventDefault();
                                                moveRole(index, e.key === "ArrowUp" ? -1 : 1);
                                            }}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setEditingRole({...role});
                                            }}>
                                        <span
                                            aria-hidden
                                            className={manageable ? "cursor-grab active:cursor-grabbing text-muted-foreground/50 hover:text-primary transition-colors" : "text-muted-foreground/40"}
                                            title={manageable ? "Déplacer" : "Rôle égal ou supérieur au vôtre"}>
                                            {manageable ? <GripVertical className="h-4 w-4"/> : <Lock className="h-4 w-4"/>}
                                        </span>
                                        {renderRoleIcon(role)}
                                        <span className="font-medium text-sm truncate">{role.name}</span>
                                        {manageable
                                            ? <span className="sr-only">, Alt et flèches haut ou bas pour le déplacer</span>
                                            : <span className="sr-only">, rôle égal ou supérieur au vôtre</span>}
                                    </button>
                                    {manageable && (
                                        <div className="flex items-center gap-1">
                                            {role.name !== DEFAULT_ROLE && (
                                                <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive"
                                                        aria-label={`Supprimer le rôle ${role.name}`}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleDelete(role.id);
                                                        }}>
                                                    <Trash2 className="h-4 w-4"/>
                                                </Button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </CardContent>
            </Card>

            <Card className="md:col-span-2 flex flex-col md:max-h-[var(--fit-height,calc(100dvh-2rem))]">
                <CardHeader>
                    <CardTitle>{editable ? "Modifier le rôle" : "Détails du rôle"}</CardTitle>
                    <CardDescription>
                        {!editingRole ? "Configurez le nom, la hiérarchie et les permissions."
                            : !editable ? "Ce rôle est égal ou supérieur au vôtre : lecture seule."
                                : isDefault ? "Rôle par défaut des membres sans autre rôle : il ne peut avoir aucune permission."
                                    : "Vous ne pouvez donner ou retirer que des permissions que vous possédez."}
                    </CardDescription>
                </CardHeader>
                <CardContent className="md:min-h-0 md:overflow-y-auto">
                    {!editingRole ? (
                        <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                            <Shield className="h-12 w-12 mb-4 opacity-20"/>
                            <p>Sélectionnez un rôle à modifier ou créez-en un nouveau.</p>
                        </div>
                    ) : (
                        <div className="space-y-6">
                            <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <Label>Nom du rôle</Label>
                                    <Input
                                        value={editingRole.name || ""}
                                        onChange={(e) => handleNameChange(e.target.value)}
                                        placeholder="ex: Modérateur"
                                        disabled={!editable || isDefault}
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label>Icône</Label>
                                    <div className={editable ? "" : "pointer-events-none opacity-60"}>
                                        <IconPicker
                                            value={editingRole.icon || "Shield"}
                                            onChange={(icon) => handleIconChange(icon)}
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* The colour of its members' names, as on Discord */}
                            <fieldset className="space-y-2" disabled={!editable}>
                                <legend className="text-sm font-medium">Couleur</legend>
                                <div className="flex flex-wrap items-center gap-2">
                                    <button type="button" onClick={() => handleColorChange(null)}
                                            aria-pressed={!editingRole.color} aria-label="Aucune couleur"
                                            className={`h-8 w-8 rounded-md border bg-background text-xs text-muted-foreground disabled:opacity-50 ${!editingRole.color ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : ""}`}>
                                        —
                                    </button>
                                    {ROLE_COLORS.map(c => (
                                        <button key={c.hex} type="button" onClick={() => handleColorChange(c.hex)}
                                                aria-pressed={editingRole.color === c.hex} aria-label={c.name} title={c.name}
                                                style={{backgroundColor: c.hex}}
                                                className={`h-8 w-8 rounded-md disabled:opacity-50 ${editingRole.color === c.hex ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : ""}`}/>
                                    ))}
                                    <label className="relative flex h-8 w-8 cursor-pointer items-center justify-center overflow-hidden rounded-md border"
                                           title="Autre couleur"
                                           style={{background: editingRole.color && !ROLE_COLORS.some(c => c.hex === editingRole.color)
                                               ? editingRole.color
                                               : "conic-gradient(#e5484d, #b07d00, #2f9e6e, #4c8bf5, #8e6cf0, #d6409f, #e5484d)"}}>
                                        <span className="sr-only">Autre couleur</span>
                                        <input type="color" className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                                               value={editingRole.color ?? "#4c8bf5"}
                                               onChange={(e) => handleColorChange(e.target.value)}/>
                                    </label>
                                    <HexColorField key={editingRole.id} value={editingRole.color ?? null}
                                                   onChange={(color) => handleColorChange(color)}/>
                                </div>
                                {/* How a name in this colour reads on each theme */}
                                <div className="flex flex-wrap gap-2" aria-label="Aperçu du nom">
                                    <span className="rounded-md border border-black/10 bg-[#f6f6f6] px-3 py-1.5 text-sm font-semibold text-[#171717]"
                                          style={{color: editingRole.color ?? undefined}}>
                                        {editingRole.name || "Nom"} · thème clair
                                    </span>
                                    <span className="rounded-md border border-white/10 bg-[#202020] px-3 py-1.5 text-sm font-semibold text-[#ededed]"
                                          style={{color: editingRole.color ?? undefined}}>
                                        {editingRole.name || "Nom"} · thème sombre
                                    </span>
                                </div>
                            </fieldset>

                            <div className="space-y-4">
                                <Label className="text-base font-bold">Permissions</Label>
                                <div className="space-y-8">
                                    {Object.entries(CATEGORIZED_PERMISSIONS).map(([category, perms]) => (
                                        <div key={category} className="space-y-4">
                                            <h4 className="text-sm font-semibold text-primary uppercase tracking-wider">{category}</h4>
                                            <div className="space-y-2">
                                                {perms.map((perm) => {
                                                    const isChecked = editingPerms.includes(perm.id);
                                                    const locked = !editable || isDefault || !holds(perm.id);
                                                    return (
                                                        <div key={perm.id}
                                                             className={`flex items-start justify-between p-3 rounded-lg border bg-card/50 transition-colors gap-4 ${locked ? 'opacity-60' : 'hover:bg-muted/50'}`}>
                                                            <div className="space-y-0.5">
                                                                <Label
                                                                    htmlFor={perm.id}
                                                                    className="text-sm font-semibold cursor-pointer"
                                                                >
                                                                    {perm.label}
                                                                </Label>
                                                                {perm.description && (
                                                                    <p className="text-xs text-muted-foreground leading-relaxed">
                                                                        {perm.description}
                                                                    </p>
                                                                )}
                                                                {editable && !isDefault && !holds(perm.id) && (
                                                                    <p className="text-xs text-muted-foreground italic">
                                                                        Vous ne possédez pas cette permission.
                                                                    </p>
                                                                )}
                                                            </div>
                                                            <Switch
                                                                id={perm.id}
                                                                checked={isChecked}
                                                                disabled={locked}
                                                                onCheckedChange={() => togglePermission(perm.id)}
                                                            />
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}
