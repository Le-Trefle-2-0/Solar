"use client";

import Link from "next/link";
import {usePathname, useRouter} from "next/navigation";
import {ArrowLeft, Bug, ChartLine, Globe, HandHeart, HeartPulse, History, type LucideIcon, Mail, ShieldUser, ShoppingBag, SquareTerminal, Users} from "lucide-react";
import {
    SidebarGroup,
    SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
} from "@/components/ui/sidebar";
import {ADMIN_GROUPS, ADMIN_PAGES, type AdminPageId, isAdminPageOpen, isAdminPath} from "@/lib/admin-pages";
import {SETTINGS_PATH} from "@/lib/settings-sections";
import {SETTINGS_ICONS, type SettingsNavSection} from "@/components/admin/settings/settings-nav";

const ICONS: Record<AdminPageId, LucideIcon> = {
    users: ShieldUser,
    recruitments: Users,
    history: History,
    stats: ChartLine,
    audience: Globe,
    load: HeartPulse,
    shop: ShoppingBag,
    donations: HandHeart,
    newsletters: Mail,
    system: SquareTerminal,
    bugs: Bug,
};

/** Configuration sections named like a page of the menu, told apart from it there */
const SECTION_LABELS: Partial<Record<SettingsNavSection["id"], string>> = {
    boutique: "Réglages de la boutique",
    newsletter: "Inscrits à la newsletter",
};

/** The last page of Solar seen outside the administration: where "Retour à Solar" leads */
export const BEFORE_ADMIN_KEY = "solar:before-administration";

function Item({href, label, icon: Icon, active, dot}: {href: string; label: string; icon: LucideIcon; active: boolean; dot?: boolean}) {
    return (
        <SidebarMenuItem>
            <SidebarMenuButton asChild isActive={active} tooltip={label}>
                <Link href={href} aria-current={active ? "page" : undefined}>
                    <span className="relative shrink-0">
                        <Icon className="size-4" aria-hidden/>
                        {dot && <span aria-hidden className="absolute -top-1 -right-1 flex h-2 w-2 rounded-full bg-red-500"/>}
                    </span>
                    <span className="truncate">{label}</span>
                    {dot && <span className="sr-only">, à traiter</span>}
                </Link>
            </SidebarMenuButton>
        </SidebarMenuItem>
    );
}

/**
 * The administration's menu, in place of Solar's while one of its pages is open: management,
 * shop and finances, then the configuration, under a way back to Solar. One column of links
 * instead of the configuration's own beside the sidebar.
 */
export function AdminSidebarNav({pages, sections, pendingDocs}: {
    pages: readonly AdminPageId[];
    sections: SettingsNavSection[];
    /** Membership files waiting for review: a dot on Bénévoles */
    pendingDocs: boolean;
}) {
    const pathname = usePathname();
    const router = useRouter();
    // Back where the member was; the home page if unknown (a new tab, storage refused)
    const goBack = (e: React.MouseEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        try {
            const last = sessionStorage.getItem(BEFORE_ADMIN_KEY);
            if (last?.startsWith("/app") && !isAdminPath(last.split("?")[0])) {
                e.preventDefault();
                router.push(last);
            }
        } catch {
            // Storage refused: the link's own target
        }
    };

    return (
        <>
            <SidebarGroup>
                <SidebarMenu>
                    <SidebarMenuItem>
                        <SidebarMenuButton asChild tooltip="Retour à Solar">
                            <Link href="/app" onClick={goBack} data-tour="admin-back">
                                <ArrowLeft aria-hidden/>
                                <span>Retour à Solar</span>
                            </Link>
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarGroup>
            <nav aria-label="Administration" className="contents">
                {ADMIN_GROUPS.map(group => {
                    const shown = ADMIN_PAGES.filter(p => p.group === group.id && pages.includes(p.id));
                    if (!shown.length) return null;
                    return (
                        <SidebarGroup key={group.id}>
                            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
                            <SidebarMenu>
                                {shown.map(p => (
                                    <Item key={p.id} href={p.url} label={p.label} icon={ICONS[p.id]}
                                          active={isAdminPageOpen(pathname, p)} dot={p.id === "users" && pendingDocs}/>
                                ))}
                            </SidebarMenu>
                        </SidebarGroup>
                    );
                })}
                {sections.length > 0 && (
                    <SidebarGroup>
                        <SidebarGroupLabel>Configuration</SidebarGroupLabel>
                        <SidebarMenu>
                            {sections.map(s => {
                                const href = `${SETTINGS_PATH}/${s.id}`;
                                return (
                                    <Item key={s.id} href={href} label={SECTION_LABELS[s.id] ?? s.label} icon={SETTINGS_ICONS[s.id]}
                                          active={pathname === href || pathname.startsWith(`${href}/`)}/>
                                );
                            })}
                        </SidebarMenu>
                        <p className="mt-4 border-t px-3 pt-4 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
                            Vos préférences personnelles (profil, notifications, apparence…) sont dans{" "}
                            <Link href="/app/settings" className="underline underline-offset-2 hover:text-foreground">vos paramètres</Link>.
                        </p>
                    </SidebarGroup>
                )}
            </nav>
        </>
    );
}
