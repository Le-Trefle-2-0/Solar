"use client";

import {createContext, useContext} from "react";
import {cn} from "@/lib/utils";

/** The names behind "<@id>" in a channel's messages, and who is reading (their mentions stand out). */
export const MentionContext = createContext<{names: Map<string, string>; me?: string}>({names: new Map()});

export const MENTION_TOKEN = /^<@([A-Za-z0-9_-]{1,128})>$/;
export const MENTION_SPLIT = /(<@[A-Za-z0-9_-]{1,128}>)/g;

/** "@Name", highlighted more when it is the reader. */
export function MentionPill({id}: {id: string}) {
    const {names, me} = useContext(MentionContext);
    return (
        <span className={cn("rounded px-0.5 font-medium", id === me
            ? "bg-amber-200 text-amber-950 dark:bg-amber-400/30 dark:text-amber-100"
            : "bg-primary/15 text-primary")}>
            @{names.get(id) ?? "membre"}
        </span>
    );
}
