"use client";

import {useEffect, useState} from "react";
import {Check, ChevronDown, MessageCircle, MessagesSquare, PenSquare, Users} from "lucide-react";
import {toast} from "sonner";
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList} from "@/components/ui/command";
import {Avatar, AvatarFallback, AvatarImage} from "@/components/ui/avatar";
import {listDirectMessagesAction, openDirectMessageAction} from "@/app/actions/direct-messages";
import type {DirectConversationItem} from "@/lib/direct-messages";
import {apiFetch} from "@/lib/api";
import {useSession} from "@/lib/auth-client";

/** A private conversation shown in the board's chat panel instead of the Chat Permanence */
export type DirectTarget = { channelId: string; name: string };

type Member = { id: string; username: string; image: string | null };

/**
 * The title of the board's chat panel, as a menu: the Chat Permanence, or a private conversation
 * (« MP ») with a volunteer of the permanence, a recent one, or any member, to write to them without
 * leaving « Suivi de permanence ». For the time of the page.
 */
export function ChatSwitcher({target, onChange, team}: {
    target: DirectTarget | null;
    onChange: (target: DirectTarget | null) => void;
    /** Those present at the permanence (the referent among them) */
    team: { id: string; name: string }[];
}) {
    const {data: session} = useSession();
    const me = session?.user?.id;
    const [open, setOpen] = useState(false);
    const [recent, setRecent] = useState<DirectConversationItem[] | null>(null);
    const [picking, setPicking] = useState(false);
    const [members, setMembers] = useState<Member[] | null>(null);

    // Read when the menu opens: a conversation may have started since
    useEffect(() => {
        if (!open) return;
        let alive = true;
        void listDirectMessagesAction().then(res => alive && setRecent(res.conversations), () => alive && setRecent([]));
        return () => {
            alive = false;
        };
    }, [open]);
    useEffect(() => {
        if (!picking || members) return;
        apiFetch("/v1/channel/1/members")
            .then((res: { members?: Member[] }) => setMembers((res.members ?? []).filter(m => m.id !== me)))
            .catch(() => setMembers([]));
    }, [picking, members, me]);

    const writeTo = async (id: string, name: string) => {
        const res = await openDirectMessageAction(id);
        if (!res.channelId) return toast.error(res.error || "La conversation n'a pas pu être ouverte.");
        setPicking(false);
        onChange({channelId: res.channelId, name});
    };

    const others = team.filter(p => p.id !== me);
    const present = new Set(others.map(p => p.id));
    const earlier = (recent ?? []).filter(c => !present.has(c.other.id)).slice(0, 6);
    const initials = (name: string) => name.slice(0, 2).toUpperCase();

    return (
        <>
            <DropdownMenu open={open} onOpenChange={setOpen}>
                <DropdownMenuTrigger className="flex min-w-0 items-center gap-2 rounded-md px-1 py-0.5 text-sm font-semibold hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                     aria-label={`${target ? `Message privé avec ${target.name}` : "Chat Permanence"} : changer de conversation`}>
                    {target ? <MessageCircle className="size-4 shrink-0 text-primary" aria-hidden/> : <MessagesSquare className="size-4 shrink-0 text-muted-foreground" aria-hidden/>}
                    <span className="truncate">{target ? `MP · ${target.name}` : "Chat Permanence"}</span>
                    <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden/>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="max-h-[70vh] w-64 overflow-y-auto">
                    <DropdownMenuItem onSelect={() => onChange(null)}>
                        <MessagesSquare aria-hidden/> Chat Permanence
                        {!target && <Check className="ml-auto" aria-hidden/>}
                    </DropdownMenuItem>
                    {others.length > 0 && (
                        <>
                            <DropdownMenuSeparator/>
                            <DropdownMenuLabel className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
                                <Users className="size-3.5" aria-hidden/> Écrire à un présent
                            </DropdownMenuLabel>
                            {others.map(p => (
                                <DropdownMenuItem key={p.id} onSelect={() => void writeTo(p.id, p.name)}>
                                    <Avatar className="size-5 rounded-md">
                                        <AvatarFallback className="rounded-md bg-primary text-[9px] font-bold text-primary-foreground">{initials(p.name)}</AvatarFallback>
                                    </Avatar>
                                    <span className="truncate">{p.name}</span>
                                    {target?.name === p.name && <Check className="ml-auto" aria-hidden/>}
                                </DropdownMenuItem>
                            ))}
                        </>
                    )}
                    {earlier.length > 0 && (
                        <>
                            <DropdownMenuSeparator/>
                            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Conversations récentes</DropdownMenuLabel>
                            {earlier.map(c => (
                                <DropdownMenuItem key={c.channelId} onSelect={() => onChange({channelId: c.channelId, name: c.other.name})}>
                                    <Avatar className="size-5 rounded-md">
                                        <AvatarImage src={c.other.image || ""} alt=""/>
                                        <AvatarFallback className="rounded-md bg-primary text-[9px] font-bold text-primary-foreground">{initials(c.other.name)}</AvatarFallback>
                                    </Avatar>
                                    <span className="truncate">{c.other.name}</span>
                                    {target?.channelId === c.channelId && <Check className="ml-auto" aria-hidden/>}
                                </DropdownMenuItem>
                            ))}
                        </>
                    )}
                    <DropdownMenuSeparator/>
                    <DropdownMenuItem onSelect={() => setPicking(true)}>
                        <PenSquare aria-hidden/> Écrire à un autre membre…
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <CommandDialog open={picking} onOpenChange={setPicking} title="Écrire à un membre" description="Cherchez le membre à qui écrire">
                <CommandInput placeholder="Écrire à…"/>
                <CommandList>
                    <CommandEmpty>{members === null ? "Chargement…" : "Aucun membre trouvé"}</CommandEmpty>
                    <CommandGroup>
                        {(members ?? []).map(m => (
                            <CommandItem key={m.id} value={`${m.username} ${m.id}`} onSelect={() => void writeTo(m.id, m.username)}>
                                <Avatar className="size-6 rounded-md">
                                    <AvatarImage src={m.image || ""} alt=""/>
                                    <AvatarFallback className="rounded-md bg-primary text-[10px] font-bold text-primary-foreground">{initials(m.username)}</AvatarFallback>
                                </Avatar>
                                {m.username}
                            </CommandItem>
                        ))}
                    </CommandGroup>
                </CommandList>
            </CommandDialog>
        </>
    );
}
