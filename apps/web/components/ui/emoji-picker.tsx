"use client";

import {
    EmojiPicker as EmojiPickerPrimitive,
    type EmojiPickerListCategoryHeaderProps,
    type EmojiPickerListEmojiProps,
    type EmojiPickerListRowProps,
} from "frimousse";
import {LoaderIcon, SearchIcon} from "lucide-react";
import * as React from "react";

import {frequentEmojiNow, subscribeFrequentEmoji, USUAL_EMOJI} from "@/lib/emoji-usage";
import {cn} from "@/lib/utils";

/** What the frequent emoji need of their picker: what is searched, and what to do with a pick */
const PickerContext = React.createContext<{
    search: string;
    setSearch: (search: string) => void;
    onEmojiSelect?: (emoji: {emoji: string; label: string}) => void;
}>({search: "", setSearch: () => undefined});

function EmojiPicker({
                         className,
                         onEmojiSelect,
                         ...props
                     }: React.ComponentProps<typeof EmojiPickerPrimitive.Root>) {
    const [search, setSearch] = React.useState("");
    return (
        <PickerContext.Provider value={{search, setSearch, onEmojiSelect}}>
        <EmojiPickerPrimitive.Root
            onEmojiSelect={onEmojiSelect}
            className={cn(
                "bg-popover text-popover-foreground isolate flex h-full w-fit flex-col overflow-hidden rounded-md",
                className
            )}
            data-slot="emoji-picker"
            {...props}
        />
        </PickerContext.Provider>
    );
}

/** The emoji the member uses most (lib/emoji-usage.ts), above the whole list; hidden during a search */
function EmojiPickerFrequent({className}: {className?: string}) {
    const {search, onEmojiSelect} = React.useContext(PickerContext);
    const emoji = React.useSyncExternalStore(subscribeFrequentEmoji, frequentEmojiNow, () => USUAL_EMOJI);
    if (search.trim()) return null;
    return (
        <div className={cn("border-b px-1 pb-1", className)} data-slot="emoji-picker-frequent" role="group" aria-label="Emoji fréquents">
            <div className="px-2 pb-2 pt-3 text-xs leading-none text-muted-foreground" aria-hidden>Fréquents</div>
            <div className="grid grid-cols-10">
                {emoji.map(e => (
                    <button key={e} type="button" onClick={() => onEmojiSelect?.({emoji: e, label: e})}
                            className="flex size-7 items-center justify-center rounded-sm text-base hover:bg-accent focus-visible:bg-accent focus-visible:outline-2 focus-visible:outline-ring">
                        {e}
                    </button>
                ))}
            </div>
        </div>
    );
}

function EmojiPickerSearch({
                               className,
                               ...props
                           }: React.ComponentProps<typeof EmojiPickerPrimitive.Search>) {
    const {search, setSearch} = React.useContext(PickerContext);
    return (
        <div
            className={cn("flex h-9 items-center gap-2 border-b px-3", className)}
            data-slot="emoji-picker-search-wrapper"
        >
            <SearchIcon className="size-4 shrink-0 opacity-50"/>
            <EmojiPickerPrimitive.Search
                className="outline-hidden placeholder:text-muted-foreground flex h-10 w-full rounded-md bg-transparent py-3 text-sm disabled:cursor-not-allowed disabled:opacity-50"
                data-slot="emoji-picker-search"
                placeholder="Rechercher…"
                aria-label="Rechercher un emoji"
                value={search}
                onChange={e => setSearch(e.target.value)}
                {...props}
            />
        </div>
    );
}

function EmojiPickerRow({children, ...props}: EmojiPickerListRowProps) {
    return (
        <div {...props} className="scroll-my-1 px-1" data-slot="emoji-picker-row">
            {children}
        </div>
    );
}

function EmojiPickerEmoji({
                              emoji,
                              className,
                              ...props
                          }: EmojiPickerListEmojiProps) {
    return (
        <button
            aria-label={emoji.label}
            {...props}
            className={cn(
                "data-[active]:bg-accent flex size-7 items-center justify-center rounded-sm text-base",
                className
            )}
            data-slot="emoji-picker-emoji"
        >
            {emoji.emoji}
        </button>
    );
}

function EmojiPickerCategoryHeader({
                                       category,
                                       ...props
                                   }: EmojiPickerListCategoryHeaderProps) {
    return (
        <div
            {...props}
            className="bg-popover text-muted-foreground px-3 pb-2 pt-3.5 text-xs leading-none"
            data-slot="emoji-picker-category-header"
        >
            {category.label}
        </div>
    );
}

function EmojiPickerContent({
                                className,
                                ...props
                            }: React.ComponentProps<typeof EmojiPickerPrimitive.Viewport>) {
    return (
        <EmojiPickerPrimitive.Viewport
            className={cn("outline-hidden relative flex-1", className)}
            data-slot="emoji-picker-viewport"
            {...props}
        >
            <EmojiPickerPrimitive.Loading
                className="absolute inset-0 flex items-center justify-center text-muted-foreground"
                data-slot="emoji-picker-loading"
            >
                <LoaderIcon className="size-4 animate-spin"/>
            </EmojiPickerPrimitive.Loading>
            <EmojiPickerPrimitive.Empty
                className="absolute inset-0 flex items-center justify-center text-muted-foreground text-sm"
                data-slot="emoji-picker-empty"
            >
                Aucun emoji trouvé.
            </EmojiPickerPrimitive.Empty>
            <EmojiPickerPrimitive.List
                className="select-none pb-1"
                components={{
                    Row: EmojiPickerRow,
                    Emoji: EmojiPickerEmoji,
                    CategoryHeader: EmojiPickerCategoryHeader,
                }}
                data-slot="emoji-picker-list"
            />
        </EmojiPickerPrimitive.Viewport>
    );
}

function EmojiPickerFooter({
                               className,
                               ...props
                           }: React.ComponentProps<"div">) {
    return (
        <div
            className={cn(
                "max-w-(--frimousse-viewport-width) flex w-full min-w-0 items-center gap-1 border-t p-2",
                className
            )}
            data-slot="emoji-picker-footer"
            {...props}
        >
            <EmojiPickerPrimitive.ActiveEmoji>
                {({emoji}) =>
                    emoji ? (
                        <>
                            <div className="flex size-7 flex-none items-center justify-center text-lg">
                                {emoji.emoji}
                            </div>
                            <span className="text-secondary-foreground truncate text-xs">
                {emoji.label}
              </span>
                        </>
                    ) : (
                        <span className="text-muted-foreground ml-1.5 flex h-7 items-center truncate text-xs">
              Choisir un emoji…
            </span>
                    )
                }
            </EmojiPickerPrimitive.ActiveEmoji>
        </div>
    );
}

export {
    EmojiPicker,
    EmojiPickerSearch,
    EmojiPickerFrequent,
    EmojiPickerContent,
    EmojiPickerFooter,
};