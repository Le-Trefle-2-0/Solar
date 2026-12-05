"use client";

import Link from "next/link";
import {usePathname} from "next/navigation";
import {Globe, Headphones, CalendarDays, Shield, ShoppingBag, FileText, Mail, Bot, type LucideIcon} from "lucide-react";
import {cn} from "@/lib/utils";
import {SETTINGS_PATH, type SettingsSectionId} from "@/lib/settings-sections";

const ICONS: Record<SettingsSectionId, LucideIcon> = {
    site: Globe,
    ecoutes: Headphones,
    planning: CalendarDays,
    roles: Shield,
    boutique: ShoppingBag,
    documents: FileText,
    newsletter: Mail,
    discord: Bot,
};

/** The sections' menu: a column beside the page on wide screens, a scrolling row above it otherwise. */
export function SettingsNav({sections}: {sections: {id: SettingsSectionId; label: string}[]}) {
    const pathname = usePathname();
    return (
        <nav aria-label="Sections de la configuration"
             className="-mx-6 overflow-x-auto px-6 lg:sticky lg:top-6 lg:mx-0 lg:w-56 lg:shrink-0 lg:overflow-visible lg:px-0">
            <ul className="flex gap-1 lg:flex-col">
                {sections.map(s => {
                    const href = `${SETTINGS_PATH}/${s.id}`;
                    const active = pathname === href || pathname.startsWith(`${href}/`);
                    const Icon = ICONS[s.id];
                    return (
                        <li key={s.id} className="shrink-0">
                            <Link href={href} aria-current={active ? "page" : undefined}
                                  className={cn(
                                      "flex items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium transition-colors",
                                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                      active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                                  )}>
                                <Icon className="size-4 shrink-0" aria-hidden/>
                                {s.label}
                            </Link>
                        </li>
                    );
                })}
            </ul>
            <p className="mt-6 hidden border-t pt-4 text-xs text-muted-foreground lg:block">
                Vos préférences personnelles (profil, notifications, apparence…) sont dans{" "}
                <Link href="/app/settings" className="underline underline-offset-2 hover:text-foreground">vos paramètres</Link>.
            </p>
        </nav>
    );
}

