"use client";
import type {Reaction} from "../../../generated/prisma";
import {apiFetch} from "@/lib/api";
import React, {useEffect, useState} from "react";
import {
    Avatar,
    AvatarFallback,
    AvatarImage,
    Badge,
    Button,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
    Popover,
    PopoverContent,
    PopoverTrigger
} from "@/components/ui";
import {Textarea} from "@/components/ui/textarea";
import {EmojiPicker, EmojiPickerContent, EmojiPickerFooter, EmojiPickerFrequent, EmojiPickerSearch} from "@/components/ui/emoji-picker";
import {Bot, Ellipsis, IdCardLanyard, Link2, Pencil, Reply, SmilePlus, Trash2} from "lucide-react";
import Image from "next/image";
import {toast} from "sonner";
import {useSocket} from "@/context/Socket";
import {cn} from "@/lib/utils";
import {MemberProfileCard} from "@/components/member-profile-card";
import {MessageAttachments} from "@/components/message-attachments";
import {LinkPreviews} from "@/components/link-previews";
import {recordEmoji} from "@/lib/emoji-usage";
import type {MessageAttachment} from "@/lib/interface";
import {ANY_MENTION_SPLIT, CHANNEL_TOKEN, ChannelMentionContext, ChannelPill, MENTION_TOKEN, MentionContext, MentionPill, MessageLinkPill} from "@/components/mentions";
import {channelMentionsToText, messageLinkPath, parseMessageLink} from "@/lib/channel-mentions";

/** Copies a link to this message, which opens its channel on it (as on Discord) */
function copyMessageLink(channelId: string, id: number) {
    navigator.clipboard.writeText(`${window.location.origin}${messageLinkPath(channelId, id)}`)
        .then(() => toast.success("Lien du message copié"))
        .catch(() => toast.error("Copie impossible"));
}
import {mentionsToText} from "@/lib/mentions";
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuSeparator,
    ContextMenuTrigger
} from "@/components/ui/context-menu";
import {errorText} from "@/lib/error-text";

export function Message(props: {
    prevDate: number,
    currentDate: number,
    timestamp: number,
    reactions: Reaction[],
    isLastInBlock: boolean,
    showAuthorInfo: boolean,
    isAuthor: boolean,
    profilePicture: string,
    authorRole: string,
    authorName: string,
    /** The author's account: their name and photo then open their profile card (not for visitors nor the bot) */
    authorId?: string,
    /** Their highest coloured role's colour, for their name */
    authorColor?: string,
    content: string,
    userID: string,
    id: number,
    channelId: string,
    canManageMessages?: boolean,
    onReply?: (payload: { id: number; authorName: string; content: string; timestamp: number }) => void,
    replyTargetId?: number,
    replyOf?: { id: number; authorName: string; content: string; image?: string | null } | undefined,
    edited?: boolean,
    undelivered?: boolean,
    readOnly?: boolean,
    attachments?: MessageAttachment[],
    /** Team chats: a preview under each link. Never in an écoute, whose links stay between its two people */
    linkPreviews?: boolean,
    /** A preview just made the message taller */
    onPreviewShown?: () => void,
}) {
    const {
        prevDate,
        currentDate,
        timestamp,
        reactions,
        isLastInBlock,
        showAuthorInfo,
        isAuthor,
        profilePicture,
        authorRole,
        authorName,
        authorId,
        authorColor,
        content,
        userID,
        id,
        channelId,
        onReply,
        replyTargetId,
        replyOf,
        canManageMessages,
        edited: wasEdited,
        undelivered,
        readOnly,
        attachments,
        linkPreviews,
        onPreviewShown,
    } = props;
    const {names: mentionNames, me} = React.useContext(MentionContext);
    const channelRefs = React.useContext(ChannelMentionContext);
    /** This message mentions the reader: it stands out, as on Discord */
    const mentionsMe = !!me && content.includes(`<@${me}>`);
    // Members only: visitors (no role) and the bot have no profile
    const withProfile = (node: React.ReactNode) => authorId && authorRole && authorRole !== 'bot' && authorRole !== 'discord'
        ? <MemberProfileCard userId={authorId} name={authorName} image={profilePicture} side="right">{node}</MemberProfileCard>
        : node;
    const {socket} = useSocket();

    // A GIF sent from the picker (KLIPY), or from Discord's (Tenor, Giphy: apps/bot/src/media.ts)
    const gifRegex = /^https:\/\/(?:static[0-9]?\.klipy\.com\/[A-Za-z0-9_\/.-]+\.(?:gif|webp)|media\.tenor\.com\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.gif|media[0-9]?\.giphy\.com\/media\/[A-Za-z0-9]+\/giphy\.gif)$/;


    const urlRegex = /(https?:\/\/[^\s]+)/g;

    const showDateSeparator = prevDate !== null && new Date(currentDate).toDateString() !== new Date(prevDate).toDateString()

    const dateObj = new Date(timestamp)
    const now = new Date()
    const yesterday = new Date()
    yesterday.setDate(now.getDate() - 1)
    const [reactionList, setReactionList] = useState<Reaction[]>(reactions);

    useEffect(() => {
        setReactionList(reactions ?? []);
    }, [reactions]);

    const isToday = dateObj.toDateString() === now.toDateString()
    const isYesterday = dateObj.toDateString() === yesterday.toDateString()

    const formattedDate = isToday
        ? dateObj.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'})
        : isYesterday
            ? `Hier à ${dateObj.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'})}`
            : dateObj.toLocaleDateString('fr-FR', {
                weekday: 'long',
                year: 'numeric',
                month: 'long',
                day: 'numeric'
            })

    const [reactionMap, setReactionMap] = useState<{ [emoji: string]: Reaction[] }>();

    useEffect(() => {
        // No prototype: an "emoji" named "__proto__" or "constructor" is just a key (#257)
        const map: { [emoji: string]: Reaction[] } = Object.create(null);
        (reactionList ?? []).forEach(r => {
            if (typeof r?.emoji !== "string") return;
            if (!Object.hasOwn(map, r.emoji)) map[r.emoji] = [];
            map[r.emoji].push(r);
        });
        setReactionMap(map);
    }, [reactionList]);

    const [isOpen, setIsOpen] = useState(false);
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [editContent, setEditContent] = useState(content);

    const handleDelete = async () => {
        try {
            const data = await apiFetch(`/v1/message/${id}`, {method: 'DELETE'});
            if (data.success) {
                toast.success('Message supprimé');
                // server will broadcast messageDelete; local removal happens via socket listener in Chat
            } else {
                toast.error(data?.error || "Suppression impossible");
            }
        } catch (e) {
            toast.error("Erreur lors de la suppression");
        }
    }

    const sendReaction = (emoji: string) => {
        apiFetch('/v1/reaction', {
            method: "POST",
            body: JSON.stringify({
                emoji,
                messageID: id,
                option: "add"
            }),
        }).then(res => {
            if (!res.success) return toast("Erreur lors de l'ajout de la réaction")
            recordEmoji([emoji]);
            socket?.emit("reaction", {channelId, reaction: res.reaction});
            // setReactionList((reactions) => [...reactions, res.reaction]);
        }).catch(e => toast.error(errorText(e, "La réaction n'a pas pu être ajoutée.")));
    }

    const handleSaveEdit = async () => {
        try {
            const data = await apiFetch(`/v1/message/${id}`, {
                method: 'PUT',
                body: JSON.stringify({content: editContent})
            });
            if (data.success) {
                toast.success('Message modifié');
                setIsEditing(false);
            } else {
                toast.error(data?.error || 'Modification impossible');
            }
        } catch (e) {
            toast.error('Erreur lors de la modification');
        }
    }

    const removeReaction = (reactionID: string, emoji: string) => {
        apiFetch('/v1/reaction', {
            method: "POST",
            body: JSON.stringify({
                id: reactionID,
                messageID: id,
                emoji,
                option: "remove"
            })
        }).then(res => {
            if (res.success) {
                socket?.emit("reactionRemove", {channelId, reaction: res.reaction});
                /* setReactionList(prev =>
                    (prev ?? []).filter(r => r.id !== reactionID)
                ); */
            }
        })
            .catch(err => {
                console.error("Erreur", err);
            });
    }

    const messageContent = (
        <div
            id={`message-${id}`}
            // Read by the "Compact" message display (globals.css)
            data-slot="message"
            data-last-in-block={isLastInBlock ? "" : undefined}
            className={cn(
                // Same room above and below the text, so a highlighted one-line message is not flush at the bottom
                "relative group w-full flex flex-row gap-2 transition-colors duration-200 rounded-lg px-2 py-1",
                isLastInBlock ? 'mb-6' : 'mb-1',
                "hover:bg-neutral-200 dark:hover:bg-neutral-800",
                replyTargetId === id ? 'ring-2 ring-blue-400 bg-blue-50/50' : '',
                // Mentions me: a band on the side, as on Discord
                mentionsMe && 'bg-amber-50 dark:bg-amber-300/[0.07] border-l-2 border-amber-400/80 rounded-l-none hover:bg-amber-100/70 dark:hover:bg-amber-300/10'
            )}
        >
            <div
                className={cn(
                    "absolute -top-4 right-2 flex gap-1 opacity-0 transition-opacity z-10",
                    // Shown on hover, and when the keyboard focus reaches them
                    !readOnly && "group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100"
                )}>
                {!readOnly && (
                    <>
                        <Popover onOpenChange={setIsOpen} open={isOpen}>
                            <PopoverTrigger asChild>
                                <Button variant="outline" aria-label={`Réagir au message de ${authorName}`}>
                                    <SmilePlus aria-hidden/>
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-fit p-0">
                                <EmojiPicker
                                    className="h-[430px] max-h-(--radix-popover-content-available-height)"
                                    onEmojiSelect={({emoji}) => {
                                        setIsOpen(false);
                                        sendReaction(emoji);
                                    }}
                                    locale="fr"
                                >
                                    <EmojiPickerSearch/>
                                    <EmojiPickerFrequent/>
                                    <EmojiPickerContent/>
                                    <EmojiPickerFooter/>
                                </EmojiPicker>
                            </PopoverContent>
                        </Popover>
                        <Button variant="outline" onClick={() => onReply ? onReply({
                            id,
                            authorName,
                            content,
                            timestamp
                        }) : toast("Fonctionnalité encore non disponible")}
                                aria-label={`Répondre à ${authorName}`}>
                            <Reply aria-hidden/>
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="outline" aria-label="Plus d'actions sur ce message">
                                    <Ellipsis aria-hidden/>
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent>
                                <DropdownMenuItem onClick={() => onReply ? onReply({
                                    id,
                                    authorName,
                                    content,
                                    timestamp
                                }) : toast("Fonctionnalité encore non disponible")}>
                                    <Reply/> Répondre
                                </DropdownMenuItem>
                                {
                                    isAuthor ?

                                        <DropdownMenuItem onClick={() => {
                                            setIsEditing(true);
                                            setEditContent(content);
                                        }}>
                                            <Pencil/> Modifier
                                        </DropdownMenuItem>
                                        : null
                                }
                                {(isAuthor || canManageMessages) ? (
                                    <DropdownMenuItem className="text-red-500"
                                                      onClick={() => setConfirmOpen(true)}>
                                        <Trash2/> Supprimer
                                    </DropdownMenuItem>
                                ) : null}
                                <DropdownMenuSeparator/>
                                <DropdownMenuItem onClick={() => copyMessageLink(channelId, id)}>
                                    <Link2/> Copier le lien du message
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onClick={() => navigator.clipboard.writeText(id.toString())
                                        .then(() => toast.success("Identifiant copié"))
                                        .catch(() => toast.error("Copie impossible"))}>
                                    <IdCardLanyard/> Copier l'identifiant
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </>
                )}
            </div>
            <div data-slot="message-gutter" className="w-12 flex-shrink-0 flex flex-col items-center justify-start pt-1">
                {showAuthorInfo ? (
                    withProfile(
                        <Avatar className="h-10 w-10 rounded-xl border">
                            <AvatarImage src={profilePicture || ""} alt={authorName}/>
                            <AvatarFallback className="rounded-xl bg-primary text-primary-foreground font-bold">
                                {authorName?.slice(0, 2).toUpperCase() || "US"}
                            </AvatarFallback>
                        </Avatar>
                    )
                ) : (
                    <span className="hidden group-hover:block group-focus-within:block text-xs text-muted-foreground">
                {dateObj.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'})}
            </span>
                )}
            </div>
            {/* No wider than the conversation, however long a link is */}
            <div className="min-w-0 flex-1">
                {replyOf && (
                    <button
                        type="button"
                        className="mb-1 text-xs text-muted-foreground hover:text-blue-700 dark:hover:text-blue-300 cursor-pointer flex items-center gap-2 border-l-2 border-gray-300 dark:border-gray-600 pl-2 max-w-[70vw] text-left"
                        onClick={() => {
                            const el = document.getElementById(`message-${replyOf.id}`);
                            el?.scrollIntoView({behavior: 'smooth', block: 'center'});
                        }}
                        title={`Aller au message #${replyOf.id}`}
                        aria-label={`En réponse à ${replyOf.authorName} : ${replyOf.content.slice(0, 60)}. Aller au message`}
                    >
                        <Avatar className="h-4 w-4 rounded-md flex-shrink-0">
                            <AvatarImage src={replyOf.image || ""} alt={replyOf.authorName}/>
                            <AvatarFallback
                                className="rounded-md bg-primary text-[8px] text-primary-foreground font-bold">
                                {replyOf.authorName?.slice(0, 2).toUpperCase() || "US"}
                            </AvatarFallback>
                        </Avatar>
                        <span className="font-medium text-foreground/80">{replyOf.authorName}</span>
                        <span
                            className="truncate">{(() => {
                            const channelNames = new Map([...channelRefs].flatMap(([id, r]) => (r.locked ? [] : [[id, r.name] as [string, string]])));
                            const text = channelMentionsToText(mentionsToText(replyOf.content, mentionNames), channelNames);
                            return text.length > 60 ? `${text.slice(0, 60)}…` : text;
                        })()}</span>
                    </button>
                )}
                {showAuthorInfo && (
                    <div className="flex flex-row items-center gap-4 mb-1">
                <span
                    className={
                        authorRole === 'bot'
                            ? 'font-semibold text-sm text-blue-800 dark:text-blue-300 flex flex-row gap-3'
                            : 'font-semibold text-sm text-foreground flex flex-row gap-3'
                    }
                >
                  {withProfile(<span className="hover:underline" style={authorColor ? {color: authorColor} : undefined}>{authorName}</span>)}
                    {/* Written on Discord (volunteers' chat bridge) by someone without a Solar account */}
                    {authorRole === 'discord' && (
                        <Badge variant="secondary" className="bg-[#5865F2]/15 text-[#4752c4] dark:text-[#aab1ff]">Discord</Badge>
                    )}
                    {authorRole === 'bot' &&
                        <Badge
                            variant="secondary"
                            className="bg-blue-600 text-white dark:bg-blue-800"
                        >
                            <Bot aria-hidden/>
                            BOT
                        </Badge>}
                </span>
                        <span className="font-light text-sm text-muted-foreground">{formattedDate}</span>
                    </div>
                )}
                {isEditing ? (
                    <div className="flex flex-col gap-2">
                        <Textarea
                            aria-label="Modifier le message"
                            value={editContent}
                            onChange={(e) => setEditContent(e.target.value)}
                            rows={3}
                            onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                    e.preventDefault();
                                    setIsEditing(false);
                                    setEditContent(content);
                                } else if (e.key === 'Enter' && !e.shiftKey) {
                                    e.preventDefault();
                                    handleSaveEdit();
                                }
                            }}
                            className="resize-none bg-background"
                        />
                        <div className="flex gap-2">
                            <Button size="sm" onClick={handleSaveEdit} disabled={!editContent.trim()}>
                                Enregistrer
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => {
                                setIsEditing(false);
                                setEditContent(content);
                            }}>
                                Annuler
                            </Button>
                            <span className="self-center text-xs text-muted-foreground">Entrée pour enregistrer, Échap pour annuler</span>
                        </div>
                    </div>
                ) : (
                    <div className="text-base font-normal text-foreground whitespace-pre-wrap wrap-anywhere max-w-full">
                        {gifRegex.test(content) ? (
                            <Image
                                src={content}
                                alt="GIF"
                                height={256}
                                width={256}
                                unoptimized
                                className="rounded-xl p-2"
                            />
                        ) : (
                            // Mentions first ("<@id>" as "@Name", "<#id>" as "# Salon"), then links and emphasis in the rest
                            content.split(ANY_MENTION_SPLIT).flatMap((segment, k) => MENTION_TOKEN.test(segment)
                                ? [<MentionPill key={`mention-${k}`} id={segment.match(MENTION_TOKEN)![1]}/>]
                                : CHANNEL_TOKEN.test(segment)
                                ? [<ChannelPill key={`channel-${k}`} id={segment.match(CHANNEL_TOKEN)![1]}/>]
                                : segment.split(/(https?:\/\/[^\s]+)/g).map((part, j) => {
                                const i = k * 1000 + j;
                                if (/https?:\/\/[^\s]+/.test(part)) {
                                    // A link to a message of Solar: its channel, with a message icon
                                    const toMessage = parseMessageLink(part, typeof window === "undefined" ? "" : window.location.host);
                                    if (toMessage) return <MessageLinkPill key={`msglink-${i}`} channelId={toMessage.channelId} path={toMessage.path}/>;
                                    return (
                                        <a
                                            key={`link-${i}`}
                                            href={part}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-blue-600 underline"
                                        >
                                            {part}
                                        </a>
                                    );
                                } else {
                                    const markdownRegex = /(\*\*([^*]+)\*\*|\*([^*]+)\*|__(.+?)__)/g;
                                    const elements: any[] = [];
                                    let lastIndex = 0;
                                    let match;
                                    while ((match = markdownRegex.exec(part)) !== null) {
                                        if (match.index > lastIndex) {
                                            elements.push(part.slice(lastIndex, match.index));
                                        }
                                        const [fullMatch, , boldText, italicText, underlineText] = match;
                                        if (boldText) {
                                            elements.push(<strong
                                                key={`bold-${i}-${match.index}`}>{boldText}</strong>);
                                        } else if (italicText) {
                                            elements.push(<em
                                                key={`italic-${i}-${match.index}`}>{italicText}</em>);
                                        } else if (underlineText) {
                                            elements.push(<u
                                                key={`underline-${i}-${match.index}`}>{underlineText}</u>);
                                        }
                                        lastIndex = match.index + fullMatch.length;
                                    }
                                    if (lastIndex < part.length) {
                                        elements.push(part.slice(lastIndex));
                                    }
                                    return <React.Fragment key={i}>{elements}</React.Fragment>;
                                }
                            }))
                        )}
                        {attachments?.length ? <MessageAttachments attachments={attachments}/> : null}
                        {wasEdited ? (
                            <span className="ml-2 text-xs text-muted-foreground italic">Modifié</span>) : null}
                        {undelivered ? (
                            <span className="ml-2 text-xs font-medium text-destructive"
                                  title="Ce message n'a pas pu être remis à la personne">
                                Non remis
                            </span>) : null}
                        {linkPreviews && !gifRegex.test(content) ? <LinkPreviews content={content} onShown={onPreviewShown}/> : null}
                    </div>
                )}

                {Object.entries(reactionMap ?? {}).length > 0 && (
                    <div className="flex flex-row gap-2 mt-2">
                        {Object.entries(reactionMap ?? {}).map(([emoji, list]) => (
                            <Badge
                                key={emoji}
                                asChild
                                variant={list.some(r => r.userID === userID) ? "secondary" : "outline"}
                                className={list.some(r => r.userID === userID) ? "text-base bg-blue-300 dark:bg-blue-800 cursor-pointer" : "text-base cursor-pointer"}
                            >
                                {/* A button: the keyboard can add or take back a reaction too */}
                                <button
                                    type="button"
                                    disabled={readOnly}
                                    aria-pressed={list.some(r => r.userID === userID)}
                                    aria-label={`${emoji} : ${list.length} réaction${list.length > 1 ? "s" : ""}${list.some(r => r.userID === userID) ? ", dont la vôtre" : ""}`}
                                    onClick={() => {
                                        if (readOnly) return;
                                        if (list.some(r => r.userID === userID)) {
                                            const reaction = list.find(r => r.userID === userID);
                                            if (!reaction) return;
                                            removeReaction(reaction.id, emoji)
                                        } else sendReaction(emoji);
                                    }}
                                >
                                    {emoji} {list.length}
                                </button>
                            </Badge>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );

    return (
        <div className="contents">
            {showDateSeparator && (
                <div className="flex items-center my-4" role="separator" aria-label={new Date(currentDate).toLocaleDateString('fr-FR', {weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'})}>
                    <div className="flex-grow border-t border-border" aria-hidden></div>
                    <span className="px-4 text-xs text-muted-foreground" aria-hidden>
                        {new Date(currentDate).toLocaleDateString('fr-FR', {
                            weekday: 'long',
                            year: 'numeric',
                            month: 'long',
                            day: 'numeric',
                        })}
                    </span>
                    <div className="flex-grow border-t border-border" aria-hidden></div>
                </div>
            )}
            {!readOnly ? (
                <ContextMenu>
                    <ContextMenuTrigger asChild>
                        <div>
                            {messageContent}
                        </div>
                    </ContextMenuTrigger>
                    <ContextMenuContent>
                        <ContextMenuItem onClick={() => onReply ? onReply({
                            id,
                            authorName,
                            content,
                            timestamp
                        }) : toast("Fonctionnalité encore non disponible")}>
                            <Reply/> Répondre
                        </ContextMenuItem>
                        {
                            isAuthor ?

                                <ContextMenuItem onClick={() => {
                                    setIsEditing(true);
                                    setEditContent(content);
                                }}>
                                    <Pencil/> Modifier
                                </ContextMenuItem>
                                : null
                        }
                        {(isAuthor || canManageMessages) ? (
                            <ContextMenuItem className="text-red-500"
                                             onClick={() => setConfirmOpen(true)}>
                                <Trash2/> Supprimer
                            </ContextMenuItem>
                        ) : null}
                        <ContextMenuSeparator/>
                        <ContextMenuItem onClick={() => copyMessageLink(channelId, id)}>
                            <Link2/> Copier le lien du message
                        </ContextMenuItem>
                        <ContextMenuItem onClick={() => navigator.clipboard.writeText(id.toString())}>
                            <IdCardLanyard/> Copier l'identifiant
                        </ContextMenuItem>
                    </ContextMenuContent>
                </ContextMenu>
            ) : messageContent}

            <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Supprimer ce message ?</DialogTitle>
                        <DialogDescription>
                            Cette action est irréversible. Le message sera définitivement supprimé.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" onClick={() => setConfirmOpen(false)}>
                            Annuler
                        </Button>
                        <Button
                            variant="destructive"
                            onClick={() => {
                                setConfirmOpen(false);
                                handleDelete();
                            }}
                        >
                            Supprimer
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    )
}