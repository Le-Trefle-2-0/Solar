"use client";

import {useCallback, useEffect, useState} from "react";
import Link from "next/link";
import {usePathname, useRouter} from "next/navigation";
import {Plus} from "lucide-react";
import {toast} from "sonner";
import {
    SidebarGroup,
    SidebarGroupAction,
    SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
} from "@/components/ui/sidebar";
import {CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList} from "@/components/ui/command";
import {Avatar, AvatarFallback, AvatarImage} from "@/components/ui/avatar";
import {listDirectMessagesAction, openDirectMessageAction} from "@/app/actions/direct-messages";
import type {DirectConversationItem} from "@/lib/direct-messages";
import {directPath, isDirectChannel} from "@/lib/direct-channel";
import {apiFetch} from "@/lib/api";
import {useSocket} from "@/context/Socket";
import {MentionBadge} from "@/components/nav-projects";

type Member = {id: string; username: string; image: string | null};

/**
 * The sidebar's "Messages privés": the member's conversations, the latest first, with a dot on
 * those with unread messages, and a button to write to any member. No one's status here: whether
 * a member is connected shows only in a permanence's channel while it is on (digital well-being).
 */
export function DirectMessagesNav({unreadIds, mentions, userId}: {unreadIds: Set<string>; mentions: Record<string, number>; userId?: string}) {
    const pathname = usePathname();
    const router = useRouter();
    const {socket} = useSocket();
    const [conversations, setConversations] = useState<DirectConversationItem[]>([]);
    const [picking, setPicking] = useState(false);
    const [members, setMembers] = useState<Member[] | null>(null);

    const load = useCallback(() => {
        void listDirectMessagesAction().then(res => setConversations(res.conversations), () => undefined);
    }, []);

    // On sign-in, and when a conversation is opened (the first message makes it appear)
    useEffect(() => {
        if (userId) load();
    }, [userId, load, pathname]);

    useEffect(() => {
        if (!socket) return;
        const onMessage = (data: {channel?: {id?: string}}) => {
            if (isDirectChannel(data?.channel?.id)) load();
        };
        socket.on("directMessage", load);
        socket.on("message", onMessage);
        return () => {
            socket.off("directMessage", load);
            socket.off("message", onMessage);
        };
    }, [socket, load]);

    // Everyone who may sign in: the members of the shared channel
    useEffect(() => {
        if (!picking || members) return;
        apiFetch("/v1/channel/1/members")
            .then((res: {members?: Member[]}) => setMembers((res.members ?? []).filter(m => m.id !== userId)))
            .catch(() => setMembers([]));
    }, [picking, members, userId]);

    const writeTo = async (memberId: string) => {
        const res = await openDirectMessageAction(memberId);
        if (!res.channelId) return toast.error(res.error || "La conversation n'a pas pu être ouverte.");
        setPicking(false);
        router.push(directPath(res.channelId));
    };

    return (
        <SidebarGroup className="group-data-[collapsible=icon]:hidden">
            <SidebarGroupLabel>Messages privés</SidebarGroupLabel>
            <SidebarGroupAction title="Écrire à un membre" aria-label="Écrire à un membre" onClick={() => setPicking(true)}>
                <Plus aria-hidden/>
            </SidebarGroupAction>
            <SidebarMenu>
                {conversations.length === 0 && (
                    <p className="px-2 py-1 text-xs text-muted-foreground">
                        Cliquez sur le nom d&apos;un membre, ou sur +, pour lui écrire.
                    </p>
                )}
                {conversations.map(c => {
                    const url = directPath(c.channelId);
                    const active = pathname === url;
                    const unread = unreadIds.has(c.channelId) && !active;
                    const mentionCount = active ? 0 : mentions[c.channelId] ?? 0;
                    return (
                        <SidebarMenuItem key={c.channelId}>
                            <SidebarMenuButton asChild isActive={active}>
                                <Link href={url} aria-current={active ? "page" : undefined} className="relative flex min-w-0 items-center gap-2">
                                    <span className="relative shrink-0">
                                        <Avatar className="size-5 rounded-md">
                                            <AvatarImage src={c.other.image || ""} alt=""/>
                                            <AvatarFallback className="rounded-md bg-primary text-[9px] font-bold text-primary-foreground">
                                                {c.other.name.slice(0, 2).toUpperCase()}
                                            </AvatarFallback>
                                        </Avatar>
                                        {!mentionCount && unread && (
                                            <span aria-hidden className="absolute -top-1 -right-1 flex h-2 w-2 rounded-full bg-red-500 motion-safe:animate-pulse"/>
                                        )}
                                    </span>
                                    <span className={unread ? "truncate font-semibold" : "truncate"}>{c.other.name}</span>
                                    {mentionCount ? <MentionBadge count={mentionCount}/> : null}
                                    {mentionCount
                                        ? <span className="sr-only">, {mentionCount} mention{mentionCount > 1 ? "s" : ""}</span>
                                        : unread && <span className="sr-only">, nouveaux messages</span>}
                                </Link>
                            </SidebarMenuButton>
                        </SidebarMenuItem>
                    );
                })}
            </SidebarMenu>
            <CommandDialog open={picking} onOpenChange={setPicking} title="Écrire à un membre"
                           description="Cherchez le membre à qui écrire">
                <CommandInput placeholder="Écrire à…"/>
                <CommandList>
                    <CommandEmpty>{members === null ? "Chargement…" : "Aucun membre trouvé"}</CommandEmpty>
                    <CommandGroup>
                        {(members ?? []).map(m => (
                            <CommandItem key={m.id} value={`${m.username} ${m.id}`} onSelect={() => void writeTo(m.id)}>
                                <Avatar className="size-6 rounded-md">
                                    <AvatarImage src={m.image || ""} alt=""/>
                                    <AvatarFallback className="rounded-md bg-primary text-[10px] font-bold text-primary-foreground">
                                        {m.username.slice(0, 2).toUpperCase()}
                                    </AvatarFallback>
                                </Avatar>
                                {m.username}
                            </CommandItem>
                        ))}
                    </CommandGroup>
                </CommandList>
            </CommandDialog>
        </SidebarGroup>
    );
}
