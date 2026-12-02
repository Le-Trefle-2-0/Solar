"use client";

import {createContext, useContext} from "react";
import {cn} from "@/lib/utils";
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
