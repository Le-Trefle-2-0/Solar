"use client"

import {type LucideIcon,} from "lucide-react"
import Link from "next/link";
import {SidebarGroup, SidebarMenu, SidebarMenuButton, SidebarMenuItem,} from "@/components/ui/sidebar"
import {usePathname} from "next/navigation";
import {cn} from "@/lib/utils";

/** The number of unread mentions, at the end of the row (9+ beyond). */
export function MentionBadge({count, className}: {count: number; className?: string}) {
    return (
        <span aria-hidden
              className={cn("ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-red-500 px-1.5 text-[11px] font-bold leading-none text-white", className)}>
            {count > 9 ? "9+" : count}
        </span>
    );
}

export function NavProjects({
                                projects,
                            }: {
    projects: {
        name: string
        url: string
        icon: LucideIcon
        /** Colour of the icon (tickets: their status). */
        iconClassName?: string
        /** Status read out after the name and shown on hover (tickets). */
        status?: string
        hasNotification?: boolean
        /** Unread mentions of the member: their number replaces the dot */
        mentionCount?: number
        /** A voice call is going on (green dot). */
        live?: boolean
    }[]
}) {
    const pathname = usePathname()

    return (
        <SidebarGroup className="group-data-[collapsible=icon]:hidden">
            <SidebarMenu>
                {projects.map((item) => {
                    // The page itself or one below it, by whole segments: /app/benevoles is not under /app/be
                    const isActive = pathname === item.url || (item.url !== '/app' && pathname.startsWith(`${item.url}/`));
                    return (
                        <SidebarMenuItem key={item.name}>
                            <SidebarMenuButton asChild isActive={isActive}>
                                {/* A real link: reachable with the keyboard, opens in a new tab */}
                                <Link href={item.url}
                                      aria-current={isActive ? "page" : undefined}
                                      title={item.status ? `${item.name} : ${item.status}` : undefined}
                                      className="relative flex min-w-0 items-center gap-2">
                                    {isActive && (
                                        <span aria-hidden className="absolute left-[-12px] h-1.5 w-1.5 rounded-full bg-primary"/>
                                    )}
                                    <span className="relative shrink-0">
                                        <item.icon className={cn("size-4 shrink-0", item.iconClassName)} aria-hidden/>
                                        {!item.mentionCount && item.hasNotification && (
                                            <span aria-hidden className="absolute -top-1 -right-1 flex h-2 w-2 rounded-full bg-red-500 motion-safe:animate-pulse"/>
                                        )}
                                        {item.live && (
                                            <span aria-hidden title="Appel en cours"
                                                  className="absolute -bottom-1 -right-1 flex h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-sidebar"/>
                                        )}
                                    </span>
                                    <span className="truncate">{item.name}</span>
                                    {item.mentionCount ? <MentionBadge count={item.mentionCount}/> : null}
                                    {item.status && <span className="sr-only">, {item.status}</span>}
                                    {item.mentionCount
                                        ? <span className="sr-only">, {item.mentionCount} mention{item.mentionCount > 1 ? "s" : ""}</span>
                                        : item.hasNotification && <span className="sr-only">, nouveaux messages</span>}
                                    {item.live && <span className="sr-only">, appel en cours</span>}
                                </Link>
                            </SidebarMenuButton>
                        </SidebarMenuItem>
                    );
                })}
            </SidebarMenu>
        </SidebarGroup>
    )
}
