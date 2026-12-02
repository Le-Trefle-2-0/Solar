/** A role as every member may read it (GET /v1/admin/roles): its order, icon and colour. */
export type RoleLook = {name: string; weight: number; icon?: string | null; color?: string | null};

/**
 * The colour of a member's name, as on Discord: that of their highest role that has one. Their
 * roles are stored comma-separated.
 */
export function roleColorOf(role: string | string[] | null | undefined, roles: RoleLook[]): string | null {
    const names = new Set((Array.isArray(role) ? role : (role ?? "").split(",")).map(r => r.trim()).filter(Boolean));
    let best: RoleLook | null = null;
    for (const r of roles) {
        if (!r.color || !names.has(r.name)) continue;
        if (!best || r.weight > best.weight) best = r;
    }
    return best?.color ?? null;
}
