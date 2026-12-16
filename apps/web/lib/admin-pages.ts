import {SETTINGS_PATH, openSettingsSections} from "@/lib/settings-sections";

/**
 * The administration area: the management pages and the configuration, grouped in the sidebar
 * once one of them is open (components/admin/admin-sidebar-nav.tsx). The pages keep their own
 * addresses; each one checks its permission, the menu only shows what is open.
 */
export const ADMIN_GROUPS = [
    {id: "gestion", label: "Gestion"},
    {id: "boutique", label: "Boutique et finances"},
    {id: "system", label: "Système"},
] as const;

export const ADMIN_PAGES = [
    {id: "users", label: "Bénévoles", url: "/app/admin/users", also: ["/app/admin/user"], group: "gestion", permission: "management.manage_accounts"},
    // Managers configure the recruitments; recruiters (recruitments.review) handle their applications there
    {id: "recruitments", label: "Recrutement", url: "/app/recruitments", group: "gestion", permission: ["recruitments.manage", "recruitments.review"]},
    {id: "history", label: "Historique", url: "/app/admin/history", group: "gestion", permission: "management.ticket_history"},
    {id: "stats", label: "Statistiques", url: "/app/admin/stats", group: "gestion", permission: "management.view_stats"},
    {id: "audience", label: "Audience du site", url: "/app/admin/audience", group: "gestion", permission: "management.view_audience"},
    {id: "load", label: "Charge des équipes", url: "/app/admin/charge", group: "gestion", permission: "management.view_team_load"},
    {id: "shop", label: "Boutique", url: "/app/boutique", group: "boutique", permission: "shop.manage"},
    {id: "donations", label: "Dons et factures", url: "/app/dons", group: "boutique", permission: "finance.manage"},
    {id: "newsletters", label: "Newsletter", url: "/app/newsletters", group: "boutique", permission: "newsletters.manage"},
    {id: "system", label: "Journaux et diagnostic", url: "/app/admin/system", group: "system", permission: "system.debug"},
    {id: "bugs", label: "Problèmes signalés", url: "/app/admin/bugs", group: "system", permission: "system.debug"},
] as const satisfies readonly {id: string; label: string; url: string; also?: readonly string[]; group: typeof ADMIN_GROUPS[number]["id"]; permission: string | readonly string[]}[];

export type AdminPageId = typeof ADMIN_PAGES[number]["id"];

/** Where the sidebar's "Administration" entry leads: the area's first page open to the member */
export const ADMIN_PATH = "/app/admin";

export function openAdminPages(permissions: readonly string[]) {
    const sudo = permissions.includes("admin.sudo");
    // A page with several permissions opens with any one of them
    return ADMIN_PAGES.filter(p => sudo || ([p.permission].flat() as string[]).some(x => permissions.includes(x)));
}

/** The first page of the area this member may open, or null without any */
export function firstAdminPage(permissions: readonly string[]): string | null {
    const page = openAdminPages(permissions)[0];
    if (page) return page.url;
    const section = openSettingsSections(permissions)[0];
    return section ? `${SETTINGS_PATH}/${section.id}` : null;
}

const under = (pathname: string, url: string) => pathname === url || pathname.startsWith(`${url}/`);

/** Whether a page belongs to the administration area (its sidebar then shows the area's menu) */
export function isAdminPath(pathname: string): boolean {
    return under(pathname, ADMIN_PATH) || ADMIN_PAGES.some(p => under(pathname, p.url));
}

/** Whether this menu entry is the page on screen (or one below it) */
export function isAdminPageOpen(pathname: string, page: typeof ADMIN_PAGES[number]): boolean {
    return [page.url, ...("also" in page ? page.also : [])].some(url => under(pathname, url));
}
