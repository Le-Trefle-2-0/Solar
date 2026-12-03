"use client";

import {createContext, useContext} from "react";
import Link from "next/link";
import {ChevronRight, Hash, Lock, MessageSquare} from "lucide-react";
import {cn} from "@/lib/utils";
import type {ChannelRef} from "@/lib/channel-mentions";
import {MemberProfileCard} from "@/components/member-profile-card";

/** The names behind "<@id>" in a channel's messages, and who is reading (their mentions stand out). */
export const MentionContext = createContext<{names: Map<string, string>; me?: string}>({names: new Map()});

export const MENTION_TOKEN = /^<@([A-Za-z0-9_-]{1,128})>$/;
export const MENTION_SPLIT = /(<@[A-Za-z0-9_-]{1,128}>)/g;

/** "@Name", a little stronger when it is the reader; opens the member's card. */
export function MentionPill({id}: {id: string}) {
    const {names, me} = useContext(MentionContext);
    const name = names.get(id) ?? "membre";
    return (
        <MemberProfileCard userId={id} name={name} side="top"
                           className={cn("inline rounded px-0.5 font-medium transition-colors", id === me
                               ? "bg-amber-200/60 text-amber-900 hover:bg-amber-200 dark:bg-amber-300/20 dark:text-amber-100 dark:hover:bg-amber-300/30"
                               : "bg-primary/15 text-primary hover:bg-primary/25")}>
            @{name}
        </MemberProfileCard>
    );
}

/** What the reader may see of the channels mentioned in a conversation (app/actions/channel-mentions.ts). */
export const ChannelMentionContext = createContext<Map<string, ChannelRef>>(new Map());

export const CHANNEL_TOKEN = /^<#([A-Za-z0-9_-]{1,128})>$/;
/** Member and channel mentions, to cut a message's text around them */
export const ANY_MENTION_SPLIT = /(<[@#][A-Za-z0-9_-]{1,128}>)/g;

/**
 * "# Name", a link to the channel; "🔒 Salon inaccessible" when the reader may not open it (as on
 * Discord: nothing more is said of it). While it is being looked up: "# salon".
 */
export function ChannelPill({id}: {id: string}) {
    const refs = useContext(ChannelMentionContext);
    const ref = refs.get(id);
    const base = "inline-flex items-baseline gap-0.5 rounded px-1 font-medium align-baseline";
    if (ref?.locked) {
        return (
            <span title="Vous n'avez pas accès à ce salon" className={cn(base, "bg-muted text-muted-foreground")}>
                <Lock className="size-3 self-center" aria-hidden/> Salon inaccessible
            </span>
        );
    }
    const label = <><Hash className="size-3.5 self-center" aria-hidden/>{ref?.name ?? "salon"}</>;
    if (!ref?.href) return <span className={cn(base, "bg-primary/15 text-primary")}>{label}</span>;
    return (
        <Link href={ref.href} className={cn(base, "bg-primary/15 text-primary hover:bg-primary/25 hover:underline")}
              aria-label={`Salon ${ref.name}`}>
            {label}
        </Link>
    );
}

/**
 * A link to a message of Solar, as on Discord: its channel's pill with a message icon, opening the
 * channel on that message; locked when the reader may not open the channel.
 */
export function MessageLinkPill({channelId, path}: {channelId: string; path: string}) {
    const refs = useContext(ChannelMentionContext);
    const ref = refs.get(channelId);
    const base = "inline-flex items-baseline gap-0.5 rounded px-1 font-medium align-baseline";
    if (ref?.locked) {
        return (
            <span title="Vous n'avez pas accès à ce salon" className={cn(base, "bg-muted text-muted-foreground")}>
                <Lock className="size-3 self-center" aria-hidden/> Salon inaccessible
                <MessageSquare className="ml-0.5 size-3 self-center" aria-hidden/>
            </span>
        );
    }
    return (
        <Link href={path} aria-label={`Message dans ${ref?.name ?? "un salon"}`}
              className={cn(base, "bg-primary/15 text-primary hover:bg-primary/25 hover:underline")}>
            <Hash className="size-3.5 self-center" aria-hidden/>{ref?.name ?? "salon"}
            <ChevronRight className="size-3 self-center opacity-60" aria-hidden/>
            <MessageSquare className="size-3.5 self-center" aria-hidden/>
        </Link>
    );
}
