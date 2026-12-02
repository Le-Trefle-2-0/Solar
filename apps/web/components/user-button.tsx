"use client";

import {Avatar, AvatarFallback, AvatarImage} from "@/components/ui/avatar";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar} from "@/components/ui/sidebar";
import {useSession} from "@/lib/auth-client";
import {signOutEverywhere} from "@/lib/sign-out";
import {LogOut, Settings} from "lucide-react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {toast} from "sonner";

export function UserButton({className}: { className?: string }) {
    const {data: session} = useSession();
    const {isMobile} = useSidebar();
    const router = useRouter();

    if (!session) return null;

    const user = session.user;
    // What other members see: the pseudo, never the full name nor the e-mail (kept in Paramètres)
    const shownName = (user as {displayUsername?: string | null}).displayUsername || user.name;
    const username = (user as {username?: string | null}).username;

    const handleSignOut = async () => {
        await signOutEverywhere(() => {
            toast.success("Déconnecté avec succès");
            router.push("/auth/sign-in");
        });
    };

    return (
        // As in Discord's user area: photo with a green dot, pseudo and "En ligne", the settings at hand
        <SidebarMenu className={className}>
            <SidebarMenuItem className="flex items-center gap-1 rounded-lg bg-sidebar-accent/60 p-1">
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <SidebarMenuButton
                            size="lg"
                            aria-label={`${shownName}, en ligne : menu du compte`}
                            className="min-w-0 flex-1 data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground hover:bg-sidebar-accent transition-colors"
                        >
                            <span className="relative shrink-0">
                                <Avatar className="h-8 w-8 rounded-full">
                                    <AvatarImage src={user.image || ""} alt=""/>
                                    <AvatarFallback className="rounded-full bg-primary text-primary-foreground font-bold">
                                        {shownName?.slice(0, 2).toUpperCase() || "US"}
                                    </AvatarFallback>
                                </Avatar>
                                <span aria-hidden className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-sidebar"/>
                            </span>
                            <div className="grid flex-1 text-left text-sm leading-tight">
                                <span className="truncate font-semibold">{shownName}</span>
                                <span className="truncate text-xs text-muted-foreground">En ligne</span>
                            </div>
                        </SidebarMenuButton>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                        className="w-[--radix-dropdown-menu-trigger-width] min-w-56 rounded-lg"
                        side={isMobile ? "bottom" : "right"}
                        align="end"
                        sideOffset={4}
                    >
                        <DropdownMenuLabel className="p-0 font-normal">
                            <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                                <Avatar className="h-8 w-8 rounded-full">
                                    <AvatarImage src={user.image || ""} alt=""/>
                                    <AvatarFallback className="rounded-full bg-primary text-primary-foreground font-bold">
                                        {shownName?.slice(0, 2).toUpperCase() || "US"}
                                    </AvatarFallback>
                                </Avatar>
                                <div className="grid flex-1 text-left text-sm leading-tight">
                                    <span className="truncate font-semibold">{shownName}</span>
                                    {username && <span className="truncate text-xs text-muted-foreground">@{username}</span>}
                                </div>
                            </div>
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator/>
                        <DropdownMenuGroup>
                            <DropdownMenuItem onClick={() => router.push("/app/settings")}>
                                <Settings className="mr-2 size-4"/>
                                Paramètres
                            </DropdownMenuItem>
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator/>
                        <DropdownMenuItem onClick={handleSignOut} className="text-destructive focus:text-destructive">
                            <LogOut className="mr-2 size-4"/>
                            Se déconnecter
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
                <Link href="/app/settings" title="Paramètres" aria-label="Paramètres"
                      className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:hidden">
                    <Settings className="size-4" aria-hidden/>
                </Link>
            </SidebarMenuItem>
        </SidebarMenu>
    );
}
