"use client"
import * as React from "react"
import {useEffect, useRef, useState} from "react"
import {
    CalendarDays,
    ChevronRight,
    Ear,
    Eye,
    Gauge,
    Hourglass,
    House,
    type LucideIcon,
    MessageSquareMore,
    MessagesSquare,
    NotebookPen,
    Phone,
    SlidersHorizontal,
    Users,
} from "lucide-react"
import {NavProjects} from "@/components/nav-projects"
import {cn} from "@/lib/utils";
import {usePathname} from "next/navigation";
import Link from "next/link";
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarMenuSub,
    SidebarMenuSubButton,
    SidebarMenuSubItem,
    SidebarSeparator,
} from "@/components/ui/sidebar"
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from "@/components/ui/collapsible";
import Image from "next/image";
import {apiFetch} from "@/lib/api";
import {Socket} from "socket.io-client";
import {useSocket} from "@/context/Socket";
import {VoiceDock} from "@/components/voice/voice-dock";
import {isTicketCallLive, useVoiceStatus} from "@/hooks/use-voice-status";
import {UserButton} from "@/components/user-button";
import {useTour} from "@/components/tour/tour-provider";
import {DEMO_PATH} from "@/lib/onboarding";
import {DirectMessagesNav} from "@/components/direct-messages-nav";
import {chatPermanenceChannelAction} from "@/app/actions/permanence-chat";
import {LAST_APP_PAGE_KEY} from "@/lib/last-app-page";
import {type SettingsNavSection} from "@/components/admin/settings/settings-nav";
import {AdminSidebarNav, BEFORE_ADMIN_KEY} from "@/components/admin/admin-sidebar-nav";
import {ADMIN_PATH, type AdminPageId, isAdminPath} from "@/lib/admin-pages";

/**
 * Where an open écoute stands, from the viewer's side: waiting for a volunteer, assigned to
 * the viewer, in progress with someone else (supervisors), observed read-only (volunteers in
 * training), or waiting for its transmission.
 */
type TicketState = "waiting" | "mine" | "in_progress" | "observing" | "report";

function ticketState(ticket: { statusName?: string; assignedUserId?: string | null; spectating?: boolean }, userId?: string): TicketState {
    if (ticket.spectating) return "observing";
    if (ticket.statusName === "waiting") return "waiting";
    if (ticket.statusName === "closed") return "report";
    return userId && ticket.assignedUserId === userId ? "mine" : "in_progress";
}

const TICKET_STATES: Record<TicketState, { label: string; icon: LucideIcon; className: string; voiceIcon: boolean }> = {
    waiting: {label: "en attente d'attribution", icon: Hourglass, className: "text-amber-600 dark:text-amber-400", voiceIcon: false},
    mine: {label: "attribuée à vous", icon: Ear, className: "text-primary", voiceIcon: true},
    in_progress: {label: "en cours avec un autre bénévole", icon: Ear, className: "text-muted-foreground", voiceIcon: true},
    observing: {label: "observée en lecture seule", icon: Eye, className: "text-violet-600 dark:text-violet-400", voiceIcon: false},
    report: {label: "transmission à rédiger", icon: NotebookPen, className: "text-sky-600 dark:text-sky-400", voiceIcon: false},
};

const NO_MENTIONS: Record<string, number> = {};

/** How long the menus slide when going into the administration or back (globals.css, .nav-in-*) */
const MENU_SLIDE_MS = 260;
const MENU_LAYER = "flex w-full min-w-0 flex-col gap-2";
/** The menu being left: over the other one, out of the way of clicks */
const LEAVING_LAYER = "pointer-events-none absolute inset-0 justify-center-safe";

export function AppSidebar({pendingDocsCount = 0, unreadChannelIds = [], pendingDocsIds = [], mentionCounts = NO_MENTIONS, permanenceChannelId = null, settingsSections = [], adminPages = [], ...props}: React.ComponentProps<typeof Sidebar> & { settingsSections?: SettingsNavSection[], adminPages?: AdminPageId[], pendingDocsCount?: number, unreadChannelIds?: string[], pendingDocsIds?: string[], mentionCounts?: Record<string, number>, permanenceChannelId?: string | null }) {
    const {rooms: voiceRooms} = useVoiceStatus();
    const {socket} = useSocket();
    const [session, setSession] = useState<any>(null);
    // The channel on screen, from the path (pages without route parameters included)
    const pathname = usePathname();
    const activeChannelId = pathname.startsWith('/app/ticket/') || pathname.startsWith('/app/messages/')
        ? decodeURIComponent(pathname.split('/').pop() || '') || null
        : pathname === '/app/be' ? '1'
            : pathname === '/app/chat' ? 'chat'
                : pathname === '/app/benevoles' ? 'benevoles'
                : null;

    // Where closing the settings leads back to (kept across a Discord sign-in round trip)
    useEffect(() => {
        if (pathname.startsWith("/app/settings")) return;
        try {
            if (!isAdminPath(pathname)) sessionStorage.setItem(BEFORE_ADMIN_KEY, pathname + window.location.search);
            sessionStorage.setItem(LAST_APP_PAGE_KEY, pathname + window.location.search);
        } catch {
            // Storage refused: the settings close to the home page
        }
    }, [pathname]);

    const [unreadIds, setUnreadIds] = useState<Set<string>>(new Set(unreadChannelIds));
    /**
     * The channel "Chat permanence" shows now: its unread mark is the only one of a permanence
     * (older permanences' unread messages can no longer be read from there). It moves on to the
     * next permanence while the page stays open: asked again every 2 minutes.
     */
    const [permanenceChannel, setPermanenceChannel] = useState<string | null>(permanenceChannelId);
    useEffect(() => {
        setPermanenceChannel(permanenceChannelId);
    }, [permanenceChannelId]);
    useEffect(() => {
        const timer = setInterval(() => {
            void chatPermanenceChannelAction().then(setPermanenceChannel, () => undefined);
        }, 120_000);
        return () => clearInterval(timer);
    }, []);
    const [pendingIds, setPendingIds] = useState<Set<string>>(new Set(pendingDocsIds));
    /** Unread mentions of me, per channel */
    const [mentions, setMentions] = useState<Record<string, number>>(mentionCounts);

    useEffect(() => {
        setMentions(mentionCounts);
    }, [mentionCounts]);

    // My écoutes (fetched below)
    const [rawTickets, setRawTickets] = useState<any[]>([]);

    useEffect(() => {
        setUnreadIds(new Set(unreadChannelIds));
    }, [unreadChannelIds]);

    useEffect(() => {
        setPendingIds(new Set(pendingDocsIds));
    }, [pendingDocsIds]);

    useEffect(() => {
        if (!socket) return;

        const handleMessage = (data: any) => {
            const channelId = data.channel?.id;
            const authorId = data.author?.id;
            const currentUserId = session?.user?.id;
            if (channelId && channelId !== activeChannelId && authorId !== currentUserId) {
                setUnreadIds(prev => new Set(prev).add(channelId));
            }
        };

        const handleChannelRead = (data: any) => {
            if (data.userId === session?.user?.id) {
                setMentions(prev => {
                    if (!prev[data.channelId]) return prev;
                    const next = {...prev};
                    delete next[data.channelId];
                    return next;
                });
                setUnreadIds(prev => {
                    const next = new Set(prev);
                    next.delete(data.channelId);
                    return next;
                });
            }
        };

        // A direct message for me, wherever I am in Solar
        const handleDirectMessage = (data: any) => {
            if (data?.channelId && data.channelId !== activeChannelId) {
                setUnreadIds(prev => new Set(prev).add(data.channelId));
            }
        };

        socket.on('message', handleMessage);
        socket.on('channelRead', handleChannelRead);
        socket.on('directMessage', handleDirectMessage);
        // Someone mentioned me: counted until I read the channel
        const handleMention = (data: any) => {
            const channelId = data?.channelId;
            if (!channelId || channelId === activeChannelId) return;
            setMentions(prev => ({...prev, [channelId]: (prev[channelId] ?? 0) + 1}));
            setUnreadIds(prev => new Set(prev).add(channelId));
        };
        socket.on('mention', handleMention);

        const handleDocumentsUpdate = (data: any) => {
            setPendingIds(prev => {
                const next = new Set(prev);
                if (data.status === 'submitted') {
                    next.add(data.userId);
                } else {
                    next.delete(data.userId);
                }
                return next;
            });
        };
        socket.on('documentsUpdate', handleDocumentsUpdate);

        return () => {
            socket.off('message', handleMessage);
            socket.off('channelRead', handleChannelRead);
            socket.off('directMessage', handleDirectMessage);
            socket.off('mention', handleMention);
            socket.off('documentsUpdate', handleDocumentsUpdate);
        };
    }, [socket, activeChannelId, session]);

    const baseData = [
        {
            name: "Accueil",
            url: "/app",
            icon: House,
        },
        {
            name: "Discussion BE libre",
            url: "/app/be",
            icon: MessageSquareMore,
            hasNotification: unreadIds.has('1') && activeChannelId !== '1'
        },
        {
            name: "Chat bénévoles",
            url: "/app/benevoles",
            icon: Users,
            hasNotification: unreadIds.has('benevoles') && activeChannelId !== 'benevoles'
        },
        {
            name: "Chat Permanence",
            url: "/app/chat",
            icon: MessagesSquare,
            hasNotification: !!permanenceChannel && unreadIds.has(permanenceChannel) && activeChannelId !== 'chat'
        },
        {
            name: "Planning",
            url: "/app/planning",
            icon: CalendarDays,
        },
        {
            name: "Suivi de permanence",
            url: "/app/live",
            icon: Gauge,
            permission: "tickets.attribute",
        },
        {
            // Management, shop, finances and configuration: one entry, its own menu once open
            name: "Administration",
            url: ADMIN_PATH,
            icon: SlidersHorizontal,
            adminArea: true,
            hasNotification: pendingDocsCount > 0 && adminPages.includes("users"),
        },
    ]

    useEffect(() => {
        const updateSession = () => apiFetch('/v1/auth/get-session').then(res => setSession(res), () => undefined);
        updateSession();

        if (!socket) return;
        socket.on('permissionsUpdate', updateSession);
        return () => {
            socket.off('permissionsUpdate', updateSession);
        };
    }, [socket]);

    const filteredBaseData = React.useMemo(() => {
        // Each restricted link names the permission its page requires (the owner holds them all)
        const permissions: string[] = (session?.user as any)?.permissions || [];
        const can = (p: string) => permissions.includes("admin.sudo") || permissions.includes(p);

        return baseData.filter(item => {
            if ((item as any).adminArea) return adminPages.length > 0 || settingsSections.length > 0;
            const required = (item as any).permission as string | undefined;
            const anyOf = (item as any).anyPermission as readonly string[] | undefined;
            if (anyOf) return anyOf.some(can);
            return !required || can(required);
        }).map(item => {
            if (item.name === "Discussion BE libre") {
                return {...item, hasNotification: unreadIds.has('1') && activeChannelId !== '1', mentionCount: activeChannelId !== '1' ? mentions['1'] : 0};
            }
            if (item.name === "Chat bénévoles") {
                return {...item, hasNotification: unreadIds.has('benevoles') && activeChannelId !== 'benevoles', mentionCount: activeChannelId !== 'benevoles' ? mentions['benevoles'] : 0};
            }
            if (item.name === "Chat Permanence") {
                // Only the channel the page shows: older permanences (and écoutes no longer listed
                // here) are never read from it, and kept the mark on for good
                const here = activeChannelId === 'chat' || !permanenceChannel;
                return {
                    ...item,
                    hasNotification: !here && unreadIds.has(permanenceChannel!),
                    mentionCount: here ? 0 : mentions[permanenceChannel!] ?? 0,
                };
            }
            if (item.name === "Administration") {
                return {...item, hasNotification: pendingIds.size > 0 && adminPages.includes("users")};
            }
            return item;
        });
    }, [session, unreadIds, activeChannelId, pendingIds, mentions, permanenceChannel, adminPages, settingsSections]);


    const MAX_TICKETS_BEFORE_COLLAPSE = 5;

    // The list is fetched when it may have changed (session, updateRequest); unread marks and the
    // open écoute are applied to it on render, so they never use an outdated copy of each other
    const userId = session?.user?.id;
    const loadTickets = React.useCallback(() => {
        apiFetch(`/v1/tickets`)
            .then((res) => {
                if (res.success) setRawTickets(res.tickets);
            })
            .catch(err => console.error('Failed to load tickets:', err));
    }, []);

    useEffect(() => {
        if (userId) loadTickets();
    }, [userId, loadTickets]);

    useEffect(() => {
        if (!socket) return;
        socket.on('updateRequest', loadTickets);
        // Taking or handing over the manager's role, watch mode: the écoutes one sees change (#334, #335)
        socket.on('permissionsUpdate', loadTickets);
        return () => {
            socket.off('updateRequest', loadTickets);
            socket.off('permissionsUpdate', loadTickets);
        };
    }, [socket, loadTickets]);

    const tickets = React.useMemo(() => rawTickets.map((ticket: any) => {
            const state = TICKET_STATES[ticketState(ticket, userId)];
            return {
                name: `Écoute ${String(ticket.id).padStart(5, '0')}`,
                url: '/app/ticket/' + ticket.channelId,
                channelId: ticket.channelId,
                // The icon tells the status; voice écoutes show a phone while in progress,
                // and a green dot while the call is going on
                icon: ticket.voice && state.voiceIcon ? Phone : state.icon,
                iconClassName: state.className,
                status: state.label,
                live: false,
                hasNotification: unreadIds.has(ticket.channelId) && activeChannelId !== ticket.channelId,
            };
        }), [rawTickets, userId, unreadIds, activeChannelId]);

    // Mark tickets whose call is going on (visible to supervisors and the assigned volunteer)
    const ticketsWithVoice = React.useMemo(
        () => tickets.map((t: any) => ({...t, live: isTicketCallLive(voiceRooms[t.channelId])})),
        [tickets, voiceRooms],
    );

    // The guided tour's demonstration écoute, in the menu while the tour is on it
    const {demoInMenu} = useTour();

    const inAdmin = (adminPages.length > 0 || settingsSections.length > 0) && isAdminPath(pathname);
    // The menu being left, kept on screen while it slides out (MENU_SLIDE_MS)
    const [menuShown, setMenuShown] = useState(inAdmin);
    const [menuLeaving, setMenuLeaving] = useState<"main" | "admin" | null>(null);
    if (menuShown !== inAdmin) {
        setMenuShown(inAdmin);
        setMenuLeaving(inAdmin ? "main" : "admin");
    }
    useEffect(() => {
        if (!menuLeaving) return;
        const timer = setTimeout(() => setMenuLeaving(null), MENU_SLIDE_MS);
        return () => clearTimeout(timer);
    }, [menuLeaving]);
    const showMain = !inAdmin || menuLeaving === "main";
    const showAdmin = inAdmin || menuLeaving === "admin";

    return (
        <Sidebar variant="inset" {...props}>
            {/* The kit's "signature" logo as drawn (Solar, un outil du Trèfle 2.0), in colour or negative
                with the theme, its "S" lined up with the menu's icons; folded sidebar: the small-size symbol */}
            <SidebarHeader className="px-5 pt-4 pb-1 group-data-[collapsible=icon]:px-2">
                <Link href="/app"
                      className="block w-fit rounded-md outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring">
                    <Image src="/solar/solar-logo-signature-couleur.svg" alt="Solar, un outil du Trèfle 2.0"
                           width={915} height={462} priority
                           className="h-16 w-auto dark:hidden group-data-[collapsible=icon]:hidden"/>
                    <Image src="/solar/solar-logo-signature-negatif.svg" alt="Solar, un outil du Trèfle 2.0"
                           width={915} height={462} priority
                           className="hidden h-16 w-auto dark:block group-data-[collapsible=icon]:!hidden"/>
                    <Image src="/solar/solar-symbole-couleur-petite-taille.svg" alt="Solar" width={32} height={32}
                           className="hidden size-8 group-data-[collapsible=icon]:block dark:group-data-[collapsible=icon]:hidden"/>
                    <Image src="/solar/solar-symbole-negatif-petite-taille.svg" alt="Solar" width={32} height={32}
                           className="hidden size-8 dark:group-data-[collapsible=icon]:block"/>
                </Link>
            </SidebarHeader>
            {/* Vertical scroll only: nothing in the list may push the sidebar sideways */}
            <SidebarContent className="relative overflow-x-hidden overflow-y-auto">
                {/* In the administration, its menu takes the place of Solar's: the one left slides out
                    while the other slides in (each keeps its place, so neither is mounted again) */}
                {showMain && (
                    <div key="main" inert={inAdmin} aria-hidden={inAdmin || undefined}
                         className={cn(MENU_LAYER, inAdmin ? `${LEAVING_LAYER} nav-out-left` : menuLeaving === "admin" && "nav-in-left")}>
                <NavProjects projects={filteredBaseData}/>
                {demoInMenu && (
                    <>
                        <SidebarSeparator/>
                        <NavProjects projects={[{name: "Écoute de démo", url: DEMO_PATH, icon: Ear, iconClassName: "text-main", status: "démonstration", hasNotification: true}]}/>
                    </>
                )}
                {tickets.length > 0 && (
                    <>
                        <SidebarSeparator/>
                        {tickets.length > MAX_TICKETS_BEFORE_COLLAPSE ? (
                            <SidebarMenu className="px-2">
                                <Collapsible asChild className="group/collapsible">
                                    <SidebarMenuItem>
                                        <CollapsibleTrigger asChild>
                                            <SidebarMenuButton tooltip="Écoutes" className="relative">
                                                <Ear/>
                                                <span>Écoutes ({tickets.length})</span>
                                                {tickets.some(t => t.hasNotification) && (
                                                    <>
                                                        <span aria-hidden className="absolute top-2 left-5 flex h-2 w-2 rounded-full bg-red-500 motion-safe:animate-pulse"/>
                                                        <span className="sr-only">, nouveaux messages</span>
                                                    </>
                                                )}
                                                <ChevronRight
                                                    className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90"/>
                                            </SidebarMenuButton>
                                        </CollapsibleTrigger>
                                        <CollapsibleContent>
                                            <SidebarMenuSub>
                                                {ticketsWithVoice.map((ticket: any) => (
                                                    <SidebarMenuSubItem key={ticket.name}>
                                                        <SidebarMenuSubButton asChild className="relative pr-6">
                                                            <Link href={ticket.url} title={`${ticket.name} : ${ticket.status}`}
                                                                  aria-current={activeChannelId === ticket.channelId ? "page" : undefined}>
                                                                <ticket.icon className={ticket.iconClassName} aria-hidden/>
                                                                <span className="truncate">{ticket.name}</span>
                                                                <span className="sr-only">, {ticket.status}</span>
                                                                {ticket.live && (
                                                                    <>
                                                                        <Phone className="size-3 text-emerald-600" aria-hidden/>
                                                                        <span className="sr-only">, appel en cours</span>
                                                                    </>
                                                                )}
                                                                {ticket.hasNotification && (
                                                                    <>
                                                                        <span aria-hidden className="absolute top-1/2 -translate-y-1/2 right-2 flex h-2 w-2 rounded-full bg-red-500 motion-safe:animate-pulse"/>
                                                                        <span className="sr-only">, nouveaux messages</span>
                                                                    </>
                                                                )}
                                                            </Link>
                                                        </SidebarMenuSubButton>
                                                    </SidebarMenuSubItem>
                                                ))}
                                            </SidebarMenuSub>
                                        </CollapsibleContent>
                                    </SidebarMenuItem>
                                </Collapsible>
                            </SidebarMenu>
                        ) : (
                            <NavProjects projects={ticketsWithVoice}/>
                        )}
                    </>
                )}
                <SidebarSeparator/>
                <DirectMessagesNav unreadIds={unreadIds} mentions={mentions} userId={session?.user?.id}/>
                    </div>
                )}
                {showAdmin && (
                    <div key="admin" inert={!inAdmin} aria-hidden={!inAdmin || undefined}
                         className={cn(MENU_LAYER, !inAdmin ? `${LEAVING_LAYER} nav-out-right` : menuLeaving === "main" && "nav-in-right")}>
                        <AdminSidebarNav pages={adminPages} sections={settingsSections} pendingDocs={pendingIds.size > 0}/>
                    </div>
                )}
            </SidebarContent>
            <SidebarFooter>
                {/* Voice connection (permanence voice channel or a voice ticket) */}
                <VoiceDock/>
                <UserButton/>
            </SidebarFooter>
        </Sidebar>
    )
}
