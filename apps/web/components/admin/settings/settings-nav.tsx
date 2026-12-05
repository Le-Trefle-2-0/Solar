"use client";

import Link from "next/link";
import {usePathname} from "next/navigation";
import {useEffect, useRef} from "react";
import {Bot, CalendarDays, FileText, Globe, Headphones, type LucideIcon, Mail, Shield, ShoppingBag} from "lucide-react";
import {cn} from "@/lib/utils";
import {SETTINGS_PATH, type SettingsSectionId} from "@/lib/settings-sections";

export const SETTINGS_ICONS: Record<SettingsSectionId, LucideIcon> = {
    site: Globe,
    ecoutes: Headphones,
    planning: CalendarDays,
    roles: Shield,
    boutique: ShoppingBag,
    documents: FileText,
    newsletter: Mail,
    discord: Bot,
};

export type SettingsNavSection = {id: SettingsSectionId; label: string};

const isOpen = (pathname: string, id: SettingsSectionId) => {
    const href = `${SETTINGS_PATH}/${id}`;
    return pathname === href || pathname.startsWith(`${href}/`);
};

/**
 * On phones, where the sidebar is a drawer, the sections stay as a scrolling row above the page,
 * in the sidebar's style.
 */
export function SettingsNav({sections}: {sections: SettingsNavSection[]}) {
    const pathname = usePathname();
    const current = useRef<HTMLAnchorElement>(null);
    // The open section in view, even far along the row
    useEffect(() => {
        current.current?.scrollIntoView({block: "nearest", inline: "center"});
    }, [pathname]);
    return (
        <nav aria-label="Sections de la configuration" className="-mx-6 overflow-x-auto px-6 md:hidden">
            <ul className="flex gap-1">
                {sections.map(s => {
                    const active = isOpen(pathname, s.id);
                    const Icon = SETTINGS_ICONS[s.id];
                    return (
                        <li key={s.id} className="shrink-0">
                            <Link href={`${SETTINGS_PATH}/${s.id}`} aria-current={active ? "page" : undefined}
                                  ref={active ? current : undefined}
                                  className={cn(
                                      "flex items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium transition-colors",
                                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                      active ? "bg-primary/[0.14] text-primary" : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
                                  )}>
                                <Icon className="size-4 shrink-0" aria-hidden/>
                                {s.label}
                            </Link>
                        </li>
                    );
                })}
            </ul>
        </nav>
    );
}
