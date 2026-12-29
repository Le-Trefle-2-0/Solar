"use client";
import {GifPicker} from "gif-picker-react";
import {ContentFilter, Klipy} from "gif-picker-react/providers/klipy";
import {EmojiPicker, EmojiPickerContent, EmojiPickerFooter, EmojiPickerFrequent, EmojiPickerSearch,} from "@/components/ui/emoji-picker";
import {
    Check,
    ChevronsUpDown,
    Hash,
    Info,
    Laugh,
    MessageCircleOff,
    NotebookPen,
    Send,
    ShieldAlert,
    TvMinimalPlay,
    Plus,
    UserRoundPlus,
    X,
    ArrowLeft,
} from "lucide-react";
import {diveOut} from "@/lib/dive";
import {AttachButton, AttachmentDraftStrip, MAX_ATTACHMENTS, useAttachmentDrafts} from "@/components/attachment-drafts";
import * as LucideIcons from "lucide-react";
import React, {FormEvent, useEffect, useMemo, useRef, useState} from "react";
import {EventData, formVolunteer, MessageAttachment, Msg, MsgWithID} from "@/lib/interface";
import {format} from "date-fns";
import {slotHours} from "@/lib/planning";
import {TicketInfoDialog, TicketInfoPanel, useTicketInfo} from "@/components/ticket-info-dialog";
import {TicketTimers} from "@/components/ticket-timers";
import {PermanencePresence} from "@/components/permanence-presence";
import {PurgeChannelButton} from "@/components/purge-channel-button";
import {usePermissions} from "@/hooks/use-permissions";
import {ObservationBar, SpectatePanel, useSpectate} from "@/components/spectate-panel";
import {z, ZodError} from "zod";
import {toast} from "sonner";
import {saveMessage} from "@/lib/messageManager";
import {useSession} from "@/lib/auth-client";
import {Socket} from "socket.io-client";
import {
    Avatar,
    AvatarFallback,
    AvatarImage,
    Badge,
    Button,
    buttonVariants,
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
    Label,
    Skeleton,
    Textarea,
    useSidebar
} from "@/components/ui";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import {zodResolver} from "@hookform/resolvers/zod"
import {useForm} from "react-hook-form"
import {cn} from "@/lib/utils"
import {Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,} from "@/components/ui/command"
import {Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage,} from "@/components/ui/form"
import {Popover, PopoverContent, PopoverTrigger,} from "@/components/ui/popover"
import type {Reaction, Ticket} from "../../../generated/prisma"
import {useRouter, useSearchParams} from "next/navigation";
import {Message} from "@/components/message";
import {useSocket} from "@/context/Socket";
import {PermanenceVoiceControls, TicketVoiceControls} from "@/components/voice/chat-voice-controls";
import {DirectCallButton} from "@/components/voice/direct-call-button";
import {apiFetch} from "@/lib/api";
import {markChannelAsRead} from "@/app/actions/chat";
import {isDirectChannel} from "@/lib/direct-channel";
import {VOLUNTEERS_CHANNEL_ID} from "@/lib/security/channelAccess";
import {MemberProfileCard} from "@/components/member-profile-card";
import {ChannelMentionContext, MentionContext} from "@/components/mentions";
import {mentionQuery, withMentionTokens} from "@/lib/mentions";
import {channelMentionIds, channelQuery, type ChannelRef, MAX_RESOLVE, messageLinkChannelIds, withChannelTokens} from "@/lib/channel-mentions";
import {channelDirectoryAction, resolveChannelsAction} from "@/app/actions/channel-mentions";
import {
    completeEmoticon,
    completeShortcode,
    loadShortcodes,
    replaceEmoticons,
    replaceShortcodes,
    searchShortcodes,
    shortcodeQuery,
    type Shortcodes,
} from "@/lib/emoji-shortcodes";
import {roleColorOf} from "@/lib/role-colors";
import {presenceLook} from "@/lib/presence";
import {applyPresenceEvent, isDoNotDisturb, loadPresences, presenceOf, useNow, usePresences} from "@/lib/presence-store";
import {ON_DUTY_EARLY_MS} from "@/lib/quiet-time";
import {MentionWarningDialog, type QuietMention, ScheduleButton, ScheduledList, useScheduledMessages} from "@/components/chat-schedule";
import {whenLabel} from "@/lib/when-label";
import {emojiIn, recordEmoji} from "@/lib/emoji-usage";
import {errorText} from "@/lib/error-text";
import {LoadError} from "@/components/ui/load-error";

/** "Nouveaux messages" divider: cleared once it has been fully on screen. One observer, cleaned up. */
function UnreadSeparator({onSeen}: { onSeen: () => void }) {
    const ref = useRef<HTMLDivElement>(null);
    const seen = useRef(onSeen);
    useEffect(() => {
        seen.current = onSeen;
    }, [onSeen]);
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const observer = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting) {
                seen.current();
                observer.disconnect();
            }
        }, {threshold: 1.0});
        observer.observe(el);
        return () => observer.disconnect();
    }, []);
    return (
        <div ref={ref} role="separator" aria-label="Nouveaux messages" className="flex items-center my-4 unread-separator">
            <div className="flex-grow h-px bg-red-500/50" aria-hidden/>
            <span className="mx-4 text-xs font-bold text-red-700 dark:text-red-400 uppercase tracking-wider bg-background px-2" aria-hidden>
                Nouveaux messages
            </span>
            <div className="flex-grow h-px bg-red-500/50" aria-hidden/>
        </div>
    );
}

/**
 * `compact`: the conversation alone, inside a panel of another page (the permanence's chat on the
 * Suivi de permanence): the height of its box, no members' column, and keys typed on the page are
 * left to it.
 */
/**
 * The conversation's toolbar floats over it from tablets up. On phones it would cover the messages: a
 * row above them, clear of the menu button.
 */
const TOOLBAR_ON_PHONES = "max-md:static max-md:order-first max-md:shrink-0 max-md:pl-10";

export function Chat(props: { channelID: string, statusID: number, compact?: boolean }) {
    const {channelID, statusID, compact = false} = props;
    const [status, setStatus] = useState(statusID);
    const gifProvider = React.useMemo(() => Klipy(process.env.NEXT_PUBLIC_KLIPY_KEY as string, {
        locale: "fr_FR",
        contentFilter: ContentFilter.HIGH,
        showBranding: true,
    }), []);
    /** A direct conversation between two members: no permanence tools, sent through the API (it tells the other member) */
    const isDirect = isDirectChannel(channelID);
    /** The volunteers' chat: no permanence tools; sent through the API too (it copies it to Discord when bridged) */
    const isVolunteers = channelID === VOLUNTEERS_CHANNEL_ID;
    const viaApi = isDirect || isVolunteers;
    /**
     * Images: in the volunteers' chats, the permanences' and direct conversations (the API checks
     * again), never in an écoute
     */
    const takesImages = status === 0;
    const attachmentDrafts = useAttachmentDrafts(takesImages);
    const [dragOver, setDragOver] = useState(false);
    // Dialogs closed by hand once their request succeeded (a closing button must not be the
    // submit button: it removes the form before the browser submits it)
    const [assignOpen, setAssignOpen] = useState(false);
    const [transmissionOpen, setTransmissionOpen] = useState(false);
    const [assigning, setAssigning] = useState(false);
    const [closeReason, setCloseReason] = useState("");
    // The écoute's information, and whether the reader is an active manager of the permanence
    // (#331, #334): they get it as a side bar, assign the écoute, and may close one nobody was
    // assigned to without a transmission. Its volunteer sees the conversation only.
    const ticketInfo = useTicketInfo(channelID, status !== 0 && !isDirect && !isVolunteers && channelID !== "1");
    const canAttribute = !!ticketInfo.info?.viewer?.manager;
    // Volunteers in training observing (watch mode, #335): read-only, no écoute toolbar
    const {state: spectate, reload: reloadSpectate} = useSpectate();
    const observation = status !== 0 && spectate?.me.request?.status === "approved"
    && (!spectate.me.request.ticket || spectate.me.request.ticket.channelId === channelID) ? spectate.me.request : null;
    const {data: session} = useSession();
    const {socket, setChannelID} = useSocket();
    const router = useRouter();
    const [emojiOpen, setEmojiOpen] = useState(false);
    /** On phones, the buttons beside the box are shown on demand */
    const [toolsOpen, setToolsOpen] = useState(false);
    const [gifOpen, setGifOpen] = useState(false);
    const [showTyping, setShowTyping] = useState(false);
    const [typingUsers, setTypingUsers] = useState<{ id: string; name: string; image: string | null }[]>([]);
    const typingTimeoutsRef = useRef<Map<string, NodeJS.Timeout>>(new Map());
    const lastTypingSentRef = useRef<number>(0);
    const [ticket, setTicket] = useState<Ticket>();
    const [currentMsg, setCurrentMsg] = useState("");
    const [channelName, setChannelName] = useState("le chat");
    const [replyTo, setReplyTo] = useState<{
        id: number;
        authorName: string;
        content: string;
        timestamp: number
    } | null>(null);
    const [chat, setChat] = useState<MsgWithID[]>([])
    const [availableCategories, setAvailableCategories] = useState<string[]>([]);
    const [loadingMessages, setLoadingMessages] = useState(true)
    /** Several tries failed: said in the place of the messages, while the tries go on */
    const [loadFailed, setLoadFailed] = useState(false)
    const [loadAttempt, setLoadAttempt] = useState(0)
    const [skeletonItems, setSkeletonItems] = useState<{ nameW: number; line1W: number; line2W: number }[]>([])
    const INITIAL_LIMIT = 60
    const [hasMore, setHasMore] = useState(true)
    const [loadingOlder, setLoadingOlder] = useState(false)
    const messagesContainerRef = useRef<HTMLDivElement>(null)
    const formRef = useRef<HTMLFormElement>(null);
    const textRef = useRef<HTMLTextAreaElement>(null);
    const rootDivRef = useRef<HTMLDivElement>(null);
    const emojiPickerRef = useRef<HTMLDivElement>(null);
    const socketRef = useRef<Socket | null>(null);
    const messagesListRef = useRef<HTMLDivElement>(null);
    const myVideoRef = useRef<HTMLVideoElement>(null);
    const callingVideoRef = useRef<HTMLVideoElement>(null);
    const [idToCall, setIdToCall] = useState('');
    const [localStream, setLocalStream] = useState<MediaStream | null>(null);
    const [available, setAvailable] = useState<formVolunteer[]>([]);
    const {toggleSidebar} = useSidebar();
    const {can} = usePermissions();
    // Deleting others' messages: messages.delete wherever the reader sees the channel, messages.manage
    // only in the channels open to every member (never an écoute nor a conversation). The API checks again.
    const canManageMessages = can("messages.delete") || (can("messages.manage") && status === 0 && !isDirect);
    const [eventInfo, setEventInfo] = useState<EventData | null>(null);
    const [loadingEvent, setLoadingEvent] = useState(false);
    const [eventDialogOpen, setEventDialogOpen] = useState(false);
    const [lastReadTimestamp, setLastReadTimestamp] = useState<number | null>(null);
    const [hasUnreadMessages, setHasUnreadMessages] = useState(false);
    const lastReadFetched = useRef<string | null>(null);

    const fetchEventInfo = async () => {
        setLoadingEvent(true);
        try {
            const res = await apiFetch(`/v1/events/channel/${channelID}`);
            if (res.success && res.event) {
                setEventInfo(res.event);
            } else {
                setEventInfo(null);
            }
        } catch (e) {
            console.error("Failed to fetch event info:", e);
            setEventInfo(null);
        } finally {
            setLoadingEvent(false);
        }
    };

    const initialAutoScrollPending = useRef(false);
    const isAtBottomRef = useRef(true);

    const messageSchema = z
        .string()
        .max(2000, "Votre message est trop long")
        .refine((val) => val.trim().length >= 1, {
            message: "Contenu du message non supporté",
        });


    /** True once saved; on failure the user is told and nothing is lost (see sendForm). */
    const sendMessage = async (content: string, attachmentIds: string[] = []): Promise<boolean> => {
        // The next keystroke says "typing" again at once
        lastTypingSentRef.current = 0;
        const msg: Msg = {
            author: {
                id: session?.user.id as string,
                name: session?.user.displayUsername as string || session?.user.name as string,
                image: session?.user.image as string,
                role: session?.user.role as string,
            },
            timestamp: Date.now(),
            channel: {
                id: channelID,
            },
            discordID: null,
            reactions: [],
            content,
            replyID: replyTo?.id ?? null,
        };

        try {
            // The server takes the author from the session and returns the stored (sanitised) content.
            // A direct message goes through the API, which sends it to the room and tells the other
            // member (sidebar, desktop notification, phone)
            // With images too: the API stores them with it and sends it to the room
            const throughApi = viaApi || attachmentIds.length > 0;
            const savedMessage: {id: number; content: string; attachments?: MessageAttachment[]} = throughApi
                ? await apiFetch("/v1/messages", {
                    method: "POST",
                    body: JSON.stringify({channelId: channelID, content, replyID: msg.replyID ?? null, ...(attachmentIds.length ? {attachmentIds} : {})}),
                }).then((res: {message: {id: number; content: string; attachments?: MessageAttachment[]}}) => res.message)
                : await saveMessage({channelId: channelID, content, replyID: msg.replyID ?? null});
            const msgWithID: MsgWithID = {
                ...msg,
                content: savedMessage.content,
                id: savedMessage.id,
                replyID: msg.replyID ?? null,
                attachments: savedMessage.attachments,
            };

            if (!throughApi) socket?.emit("sendMessage", msgWithID);
            isAtBottomRef.current = true;
            setChat((pre) => {
                if (savedMessage.id && pre.some(m => m.id === savedMessage.id)) return pre;
                return [...pre, msgWithID];
            });
            recordEmoji(emojiIn(savedMessage.content));
            return true;
        } catch (error) {
            console.error("Error saving message:", error);
            toast.error(errorText(error, "Le message n'a pas pu être envoyé. Réessayez."));
            return false;
        }
    };

    /**
     * The text to send: the "@Name" and "#Salon" picked from the suggestions as mentions, the
     * ":name:" and the smileys left (";)" at the very end) as emoji
     */
    const prepareContent = (draft: string) =>
        replaceEmoticons(replaceShortcodes(withChannelTokens(withMentionTokens(draft, pickedMentions), pickedChannels), shortcodes ?? {}));

    const clearComposer = () => {
        setCurrentMsg("");
        setReplyTo(null);
        setMention(null);
        setEmojiPick(null);
        setChannelPick(null);
    };

    /** A link's preview came in under a message: the end of the conversation stays in sight */
    const stayAtEnd = () => {
        const el = messagesContainerRef.current;
        if (el && isAtBottomRef.current) el.scrollTop = el.scrollHeight;
    };

    const sendDraft = async (draft: string) => {
        const reply = replyTo;
        // The images stay shown until the message is saved: they come back with the text if not
        const imageIds = attachmentDrafts.ids;
        clearComposer();
        const sent = await sendMessage(prepareContent(draft), imageIds);
        // Not saved: the text and the reply come back, so nothing typed is lost
        if (!sent) {
            setCurrentMsg(current => current || draft);
            setReplyTo(current => current ?? reply);
        } else {
            setPickedMentions(new Map());
            setPickedChannels(new Map());
            attachmentDrafts.clear();
        }
    };

    // ---- Digital well-being: scheduled send, and a word before mentioning someone resting
    /** Not in an écoute: the person listened to reads it live */
    const canSchedule = status === 0;
    const scheduled = useScheduledMessages(channelID, canSchedule);
    const scheduleDraft = async (at: Date): Promise<boolean> => {
        const draft = currentMsg.trim();
        if (!draft) {
            toast.error("Écrivez d'abord le message à programmer.");
            return false;
        }
        try {
            await apiFetch("/v1/scheduled-messages", {
                method: "POST",
                body: JSON.stringify({channelId: channelID, content: prepareContent(currentMsg), replyID: replyTo?.id ?? null, sendAt: at.toISOString()}),
            });
            clearComposer();
            setPickedMentions(new Map());
            setPickedChannels(new Map());
            toast.success(`Message programmé ${whenLabel(at)}`, {description: "Vous seul·e le voyez d'ici là, sous la zone de saisie."});
            void scheduled.reload();
            return true;
        } catch (error) {
            toast.error(errorText(error, "Le message n'a pas pu être programmé."));
            return false;
        }
    };
    /** The members mentioned in the box who are not connected or in Ne pas déranger */
    const [quietMentions, setQuietMentions] = useState<QuietMention[] | null>(null);
    const quietMentionsIn = (draft: string): QuietMention[] => {
        if (!canMention) return [];
        const result: QuietMention[] = [];
        for (const [name, id] of pickedMentions) {
            if (id === session?.user.id || !draft.includes(`@${name}`)) continue;
            if (isDoNotDisturb(id)) result.push({id, name, why: "dnd"});
            else if (!onlineIds.has(id)) result.push({id, name, why: "offline"});
        }
        return result;
    };

    const sendForm = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (attachmentDrafts.uploading) return toast.info("Les images sont encore en cours d'envoi, un instant.");
        // Images alone make a message
        const withImages = attachmentDrafts.ids.length > 0;

        if (!withImages || currentMsg.trim()) {
            try {
                messageSchema.parse(currentMsg);
            } catch (error) {
                if (error instanceof ZodError) {
                    return toast.error(error.issues[0].message);
                }
            }
        }
        if (currentMsg === "" && !withImages) return;
        const quiet = quietMentionsIn(currentMsg);
        if (quiet.length) return setQuietMentions(quiet);
        await sendDraft(currentMsg);
    }

    // As on Discord: typing while the page is in front, wherever the focus is (not in another
    // field nor a dialog), writes in the message box. Shortcuts (Ctrl, Alt, ⌘), Tab, arrows,
    // function keys and the like are left alone; Ctrl/⌘ + V pastes into the box too.
    useEffect(() => {
        if (compact) return;
        const onKeyDown = (e: KeyboardEvent) => {
            const box = textRef.current;
            if (!box || box.disabled || box.readOnly || e.defaultPrevented || e.isComposing) return;
            if (document.activeElement === box || !document.hasFocus()) return;
            const altGraph = e.getModifierState?.("AltGraph");
            const paste = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "v";
            // A character typed (AltGr counts: @, €, { on French keyboards), not a shortcut
            const character = e.key.length === 1 && e.key !== " " && (altGraph || (!e.ctrlKey && !e.metaKey && !e.altKey));
            if (!character && !paste) return;
            const active = document.activeElement as HTMLElement | null;
            if (active && active !== document.body) {
                if (active.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)) return;
                if (active.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [cmdk-root]')) return;
            }
            // A dialog or a menu open elsewhere keeps the keys
            if (document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]')) return;
            box.focus();
            // The key's character then lands in the box, at its end
            const end = box.value.length;
            box.setSelectionRange(end, end);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [compact]);

    const sendTyping = async () => {
        const now = Date.now();
        if (now - (lastTypingSentRef.current || 0) < 1500) return;
        lastTypingSentRef.current = now;
        await socket?.emit('typing', {
            id: channelID,
            user: {
                id: session?.user.id,
                name: (session?.user.displayUsername as string) || (session?.user.name as string),
                image: session?.user.image as string | null,
            }
        });
    }

    type UserFromList = {
        id: string;
        username: string;
        image: string | null;
        role: string | string[];
    };

    const [onlineUsers, setOnlineUsers] = useState<UserFromList[]>([]);
    const [allMembers, setAllMembers] = useState<UserFromList[]>([]);
    const memberNames = useMemo(() => new Map(allMembers.map(m => [m.id, m.username])), [allMembers]);
    /** The members, for the socket handlers (which keep their first render's values) */
    const allMembersRef = useRef<UserFromList[]>([]);
    useEffect(() => {
        allMembersRef.current = allMembers;
    }, [allMembers]);

    // ---- Mentions: "@" in the box suggests the channel's members (not in écoutes, read by the visitor)
    const canMention = status === 0;
    /** The "@query" being typed, and the highlighted suggestion */
    const [mention, setMention] = useState<{query: string; index: number} | null>(null);
    /** "@Name" picked from the suggestions → member id, turned into mentions when sending */
    const [pickedMentions, setPickedMentions] = useState<Map<string, string>>(() => new Map());
    /** "#Name" picked from the suggestions → channel id, turned into "<#id>" when sending */
    const [pickedChannels, setPickedChannels] = useState<Map<string, string>>(() => new Map());
    const mentionCandidates = mention
        ? allMembers
            .filter(m => m.id !== session?.user.id && m.username.toLowerCase().includes(mention.query.toLowerCase()))
            .slice(0, 8)
        : [];
    const updateMention = (value: string, caret: number | null) => {
        if (!canMention) return;
        const query = mentionQuery(value.slice(0, caret ?? value.length));
        setMention(query === null ? null : {query, index: 0});
    };
    const pickMention = (member: UserFromList) => {
        const box = textRef.current;
        const caret = box?.selectionStart ?? currentMsg.length;
        const before = currentMsg.slice(0, caret).replace(/@[^\s@<>]*$/,`@${member.username} `);
        const next = before + currentMsg.slice(caret);
        setPickedMentions(prev => new Map(prev).set(member.username, member.id));
        setCurrentMsg(next);
        setMention(null);
        requestAnimationFrame(() => {
            box?.focus();
            box?.setSelectionRange(before.length, before.length);
        });
    };
    /** Names behind the mentions shown in the messages, and the reader (their mentions stand out) */
    const mentionNames = React.useMemo(() => {
        const names = new Map<string, string>();
        for (const m of allMembers) names.set(m.id, m.username);
        return names;
    }, [allMembers]);
    const mentionLayerRef = useRef<HTMLDivElement>(null);
    /** The box's text cut around the "@Name" and "#Salon" picked from the suggestions (coloured behind it) */
    const mentionSegments = React.useMemo(() => {
        const tokens = [
            ...[...pickedMentions.keys()].map(n => "@" + n),
            ...[...pickedChannels.keys()].map(n => "#" + n),
        ].sort((a, b) => b.length - a.length);
        if (!tokens.length || !currentMsg) return [{text: currentMsg}] as {text: string; id?: string}[];
        const escaped = tokens.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
        const re = new RegExp("(" + escaped.join("|") + ")", "g");
        return currentMsg.split(re).filter(Boolean).map(text => ({
            text,
            id: text.startsWith("@") ? pickedMentions.get(text.slice(1))
                : text.startsWith("#") ? pickedChannels.get(text.slice(1)) : undefined,
        }));
    }, [currentMsg, pickedMentions, pickedChannels]);
    const mentionContext = React.useMemo(() => ({names: mentionNames, me: session?.user.id}), [mentionNames, session?.user.id]);

    // ---- Channel mentions, as on Discord: "#" suggests the channels the member may open; in the
    // messages "<#id>" shows as "# Salon", or locked for a reader who may not open it. Never in an
    // écoute (canMention): the person listened to reads its messages.
    /** What the reader may see of each channel mentioned in this conversation */
    const [channelRefs, setChannelRefs] = useState<Map<string, ChannelRef>>(() => new Map());
    const requestedChannels = useRef(new Set<string>());
    // Mentioned channels, and the channels of the message links
    const mentionedChannels = React.useMemo(() => {
        const text = chat.map(m => m.content).join(" ");
        return [...new Set([...channelMentionIds(text), ...messageLinkChannelIds(text)])];
    }, [chat]);
    useEffect(() => {
        const missing = mentionedChannels.filter(id => !requestedChannels.current.has(id)).slice(0, MAX_RESOLVE);
        if (!missing.length) return;
        for (const id of missing) requestedChannels.current.add(id);
        void resolveChannelsAction(missing).then(refs => setChannelRefs(prev => {
            const next = new Map(prev);
            for (const r of refs) next.set(r.id, r);
            // Not answered for: not to be opened
            for (const id of missing) if (!next.has(id)) next.set(id, {id, locked: true});
            return next;
        }), () => undefined);
    }, [mentionedChannels]);
    /** The channels that may be mentioned, loaded at the first "#" */
    const [channelDirectory, setChannelDirectory] = useState<Extract<ChannelRef, {locked: false}>[] | null>(null);
    const [channelPick, setChannelPick] = useState<{query: string; index: number} | null>(null);
    const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const channelCandidates = channelPick && channelDirectory
        ? channelDirectory.filter(c => c.id !== channelID && fold(c.name).includes(fold(channelPick.query))).slice(0, 8)
        : [];
    const updateChannel = (value: string, caret: number | null) => {
        if (!canMention) return;
        const query = channelQuery(value.slice(0, caret ?? value.length));
        setChannelPick(query === null ? null : {query, index: 0});
        if (query !== null && channelDirectory === null) {
            setChannelDirectory([]);
            void channelDirectoryAction().then(setChannelDirectory, () => setChannelDirectory(null));
        }
    };
    const pickChannel = (channel: Extract<ChannelRef, {locked: false}>) => {
        const box = textRef.current;
        const caret = box?.selectionStart ?? currentMsg.length;
        const before = currentMsg.slice(0, caret).replace(/#[^\s#<>]*$/, `#${channel.name} `);
        setPickedChannels(prev => new Map(prev).set(channel.name, channel.id));
        // Shown at once in the message once sent, without asking again
        setChannelRefs(prev => new Map(prev).set(channel.id, channel));
        requestedChannels.current.add(channel.id);
        setCurrentMsg(before + currentMsg.slice(caret));
        setChannelPick(null);
        requestAnimationFrame(() => {
            box?.focus();
            box?.setSelectionRange(before.length, before.length);
        });
    };
    const showChannelList = !!channelPick && channelCandidates.length > 0;

    // ---- Emoji shortcodes, as on Discord: ":wink:" becomes 😉, ":wi" suggests (lib/emoji-shortcodes.ts)
    const [shortcodes, setShortcodes] = useState<Shortcodes | null>(null);
    useEffect(() => {
        void loadShortcodes().then(setShortcodes, () => undefined);
    }, []);
    /** The ":query" being typed, and the highlighted suggestion */
    const [emojiPick, setEmojiPick] = useState<{query: string; index: number} | null>(null);
    const emojiCandidates = emojiPick && shortcodes ? searchShortcodes(emojiPick.query, shortcodes) : [];
    const updateEmoji = (value: string, caret: number | null) => {
        const query = shortcodeQuery(value.slice(0, caret ?? value.length));
        setEmojiPick(query === null ? null : {query, index: 0});
    };
    const pickEmoji = (emoji: string) => {
        const box = textRef.current;
        const caret = box?.selectionStart ?? currentMsg.length;
        const before = currentMsg.slice(0, caret).replace(/:[a-z0-9_+\-]*$/i, `${emoji} `);
        setCurrentMsg(before + currentMsg.slice(caret));
        setEmojiPick(null);
        requestAnimationFrame(() => {
            box?.focus();
            box?.setSelectionRange(before.length, before.length);
        });
    };
    const showEmojiList = !!emojiPick && emojiCandidates.length > 0 && !(mention && mentionCandidates.length > 0);
    const onlineIds = new Set(onlineUsers.map(u => u.id));
    const onlineMemberCount = allMembers.filter(m => onlineIds.has(m.id)).length;
    /** In a direct conversation: the other member, with their status (offline when not connected) */
    const directOther = isDirect ? allMembers.find(m => m.id !== session?.user.id) : undefined;

    // Roles as configured on the roles page (name, order, icon); refreshed when they change.
    const [configuredRoles, setConfiguredRoles] = useState<{ name: string; weight: number; icon?: string | null; color?: string | null }[]>([]);
    /** A member's name colour: their highest coloured role, as on Discord */
    const colorOf = (role: string | string[] | null | undefined) => roleColorOf(role, configuredRoles);
    /** Members' statuses (online, absent, ne pas déranger), shown on the online ones */
    const presences = usePresences();
    const presenceNow = useNow();
    /**
     * Digital well-being: who is connected, and their status, show only in a permanence's channel
     * while it is on (from half an hour before). Elsewhere the members are listed without them.
     */
    const presenceShown = !!eventInfo && !eventInfo.cancelledAt
        && new Date(eventInfo.start).getTime() - ON_DUTY_EARLY_MS <= presenceNow && presenceNow < new Date(eventInfo.end).getTime();
    // The permanence of this channel, if it is one: whether statuses show here
    const permanenceChannel = status === 0 && !isDirect && !isVolunteers && channelID !== "1";
    useEffect(() => {
        if (permanenceChannel) void fetchEventInfo();
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per channel
    }, [channelID, permanenceChannel]);
    useEffect(() => {
        const load = () => apiFetch('/v1/admin/roles')
            .then((res: any) => setConfiguredRoles(Array.isArray(res?.roles) ? res.roles : []))
            .catch(() => undefined);
        load();
        if (!socket) return;
        socket.on('permissionsUpdate', load);
        return () => {
            socket.off('permissionsUpdate', load);
        };
    }, [socket]);

    // Members keep their whole role list (comma-joined); grouping happens at display time.
    const getHighestRole = (role: string | string[] | undefined | null): string =>
        (Array.isArray(role) ? role.join(',') : role || '');


    useEffect(() => {
        if (!socket) return;

        let timer: NodeJS.Timeout;
        let pollId: NodeJS.Timeout | null = null;

        const ensureSelfIncluded = (users: UserFromList[]): UserFromList[] => {
            if (!session?.user) return users;
            const me: UserFromList = {
                id: session.user.id as string,
                username: (session.user.displayUsername as string) || (session.user.name as string),
                image: (session.user.image as string) || null,
                role: getHighestRole(session.user.role as any),
            };
            return users.some(u => u.id === me.id) ? users : [...users, me];
        };

        const requestSnapshot = () => {
            if (!socket) return;
            socket.emit('getOnlineUsers', {channelID}, (users: UserFromList[]) => {
                const normalized = (users || []).map(u => ({...u, role: getHighestRole(u.role as any)}));
                setOnlineUsers(ensureSelfIncluded(normalized));
            });
        };

        const handleConnect = () => {
            if (!socket) return;
            requestSnapshot();
            // Also refresh members list to ensure consistency
            apiFetch(`/v1/channel/${channelID}/members`)
                .then((res: any) => {
                    if (res.success && res.members) {
                        setAllMembers(res.members.map((u: any) => ({...u, role: getHighestRole(u.role)})));
                    }
                }).catch(() => {
            });
        }

        // initial snapshot
        handleConnect();

        function handleUserList(users: UserFromList[]) {
            const normalized = (users || []).map(u => ({...u, role: getHighestRole(u.role as any)}));
            setOnlineUsers(ensureSelfIncluded(normalized));
        }

        socket.on("userList", handleUserList);

        // Online = connected to Solar, whatever the page they are on
        const handleOnline = (payload: { user: UserFromList }) => {
            if (!payload?.user) return;
            const normalizedUser = {...payload.user, role: getHighestRole(payload.user.role as any)};
            setOnlineUsers(prev => prev.some(u => u.id === normalizedUser.id) ? prev : [...prev, normalizedUser]);
        };
        const handleOffline = (payload: { user: UserFromList }) => {
            if (payload?.user) setOnlineUsers(prev => prev.filter(u => u.id !== payload.user.id));
        };

        socket.on("userOnline", handleOnline);
        socket.on("userOffline", handleOffline);
        // A member changed their status; after a reconnection, statuses may have changed meanwhile
        socket.on("userPresence", applyPresenceEvent);
        const reloadPresences = () => void loadPresences(true);
        socket.on("connect", reloadPresences);

        const onMessage = (incoming: Msg) => {
            if (incoming.channel.id === channelID) {
                // A live message names its author as one loaded from the API does (author.name);
                // older relays sent it as username only
                const raw = incoming.author as Msg["author"] & {username?: string};
                const data: Msg = raw && !raw.name
                    ? {...incoming, author: {...raw, name: raw.username || allMembersRef.current.find(m => m.id === raw.id)?.username || ""}}
                    : incoming;
                const isMe = data.author.id === session?.user.id;
                setChat((pre) => {
                    const exists = (data as MsgWithID).id && pre.some(m => m.id === (data as MsgWithID).id);
                    if (exists) return pre;
                    return [...pre, data as MsgWithID];
                })
                // Their message is here: no longer "typing"
                const authorId = data.author?.id;
                if (authorId) {
                    const pending = typingTimeoutsRef.current.get(authorId);
                    if (pending) clearTimeout(pending);
                    typingTimeoutsRef.current.delete(authorId);
                    setTypingUsers(prev => {
                        const next = prev.filter(p => p.id !== authorId);
                        if (next.length === 0) setShowTyping(false);
                        return next;
                    });
                }
                if (timer) clearTimeout(timer)
                
                // Mark as read if at bottom or if it's my own message
                if (isAtBottomRef.current || isMe) {
                    markChannelAsRead(channelID);
                    setLastReadTimestamp(Date.now());
                } else if (document.hasFocus()) {
                    markChannelAsRead(channelID);
                }
            }
        };

        const onTyping = (data: any) => {
            // Never oneself (this tab, or another tab of the same account)
            if (data?.user?.id && data.user.id === session?.user.id) return;
            if (data && data.user && data.id === channelID) {
                const u = data.user as { id: string; name: string; image: string | null };
                setTypingUsers(prev => {
                    const exists = prev.some(p => p.id === u.id);
                    const next = exists ? prev.map(p => p.id === u.id ? u : p) : [...prev, u];
                    return next;
                });
                setShowTyping(true);
                const timeouts = typingTimeoutsRef.current;
                if (timeouts.has(u.id)) clearTimeout(timeouts.get(u.id)!);
                const t = setTimeout(() => {
                    setTypingUsers(prev => {
                        const next = prev.filter(p => p.id !== u.id);
                        if (next.length === 0) setShowTyping(false);
                        return next;
                    });
                    const timeouts2 = typingTimeoutsRef.current;
                    timeouts2.delete(u.id);
                }, 5000);
                timeouts.set(u.id, t);
            } else {
                setShowTyping(true);
                if (timer) clearTimeout(timer);
                timer = setTimeout(() => {
                    setShowTyping(false);
                }, 3000);
            }
        };

        const onReactionAdd = (data: any) => {
            setChat(prev =>
                prev.map(message => {
                    if (message.id === data.messageID) {
                        const reaction = data.reaction;
                        const existingReactions = message.reactions ?? [];
                        const existsById = existingReactions.some(r => r.id === reaction.id);
                        if (existsById) {
                            const updated = existingReactions.map(r => r.id === reaction.id ? reaction : r);
                            return {...message, reactions: updated};
                        }
                        const existsByUserEmoji = existingReactions.some(r => r.userID === reaction.userID && r.emoji === reaction.emoji);
                        if (existsByUserEmoji) {
                            const updated = existingReactions.map(r => (r.userID === reaction.userID && r.emoji === reaction.emoji) ? reaction : r);
                            return {...message, reactions: updated};
                        }
                        return {...message, reactions: [...existingReactions, reaction]};
                    }
                    return message;
                })
            );
        };

        const onMessageEdit = (data: { messageID: number; content: string; edited?: boolean }) => {
            setChat(prev => prev.map(m => m.id === data.messageID ? {
                ...m,
                content: data.content,
                edited: data.edited ?? true
            } : m));
        };

        const onStatusUpdate = (data: { channelId: string; statusId: number; statusName: string }) => {
            if (data.channelId === channelID) {
                setStatus(data.statusId);
                // Also update local ticket object if present
                setTicket(prev => prev ? {...prev, statusName: data.statusName} : prev);
            }
        };

        const onReactionRemove = (data: any) => {
            const {messageID, reactionID} = data;

            setChat(prev =>
                prev.map(message => {
                    if (message.id === messageID) {
                        const filteredReactions = (message.reactions ?? []).filter(
                            r => r.id !== reactionID
                        );

                        return {
                            ...message,
                            reactions: filteredReactions
                        };
                    }
                    return message;
                })
            );
        };

        const onMessageDelete = (data: { messageID: number }) => {
            setChat(prev => prev.filter(m => m.id !== data.messageID));
        };

        // Every message deleted at once by a manager (#330): what was written since stays
        const onChannelPurged = (data: { channelId: string; upTo: number }) => {
            if (data.channelId !== channelID) return;
            setChat(prev => prev.filter(m => m.id === undefined || m.id > data.upTo));
            toast.info("Les messages de ce salon ont été supprimés.");
        };

        // Discord écoutes: the bot could not deliver a message to the user (#298)
        const onMessageUndelivered = (data: { id: number }) => {
            setChat(prev => prev.map(m => m.id === data.id ? {...m, undelivered: true} : m));
        };

        socket.on('connect', handleConnect);
        socket.on('reconnect', handleConnect as any);
        socket.on('reconnect_attempt', requestSnapshot as any);

        // periodic reconciliation in case any event was missed
        pollId = setInterval(requestSnapshot, 10000);

        socket.on("message", onMessage);
        socket.on('typingIndicator', onTyping);
        socket.on('reactionAdd', onReactionAdd);
        socket.on('messageEdit', onMessageEdit);
        socket.on('ticketStatusUpdate', onStatusUpdate);
        socket.on('reactionRemove', onReactionRemove);
        socket.on('messageDelete', onMessageDelete);
        socket.on('channelPurged', onChannelPurged);
        socket.on('messageUndelivered', onMessageUndelivered);

        return () => {
            socket.off('userList', handleUserList);
            socket.off('userOnline', handleOnline);
            socket.off('userOffline', handleOffline);
            socket.off('userPresence', applyPresenceEvent);
            socket.off('connect', reloadPresences);
            socket.off('connect', handleConnect);
            socket.off('reconnect', handleConnect as any);
            socket.off('reconnect_attempt', requestSnapshot as any);
            if (pollId) clearInterval(pollId);
            socket.off('message', onMessage);
            socket.off('reactionAdd', onReactionAdd);
            socket.off('reactionRemove', onReactionRemove);
            socket.off('typingIndicator', onTyping);
            socket.off('messageDelete', onMessageDelete);
            socket.off('channelPurged', onChannelPurged);
            socket.off('messageUndelivered', onMessageUndelivered);
            socket.off('messageEdit', onMessageEdit);
            socket.off('ticketStatusUpdate', onStatusUpdate);
        };
    }, [socket, channelID, session?.user]);

    useEffect(() => {
        markChannelAsRead(channelID);

        const onFocus = () => markChannelAsRead(channelID);
        window.addEventListener('focus', onFocus);
        return () => window.removeEventListener('focus', onFocus);
    }, [channelID]);

    // The écoute behind the channel: fetched again when its status changes, without reloading
    // the messages (they do not depend on it)
    const isTicket = status !== 0;
    useEffect(() => {
        if (!isTicket) return;
        let cancelled = false;
        apiFetch(`/v1/tickets/findBy/channelID`, {
            method: "POST",
            body: JSON.stringify({channelID}),
        }).then((d) => {
            if (!cancelled) setTicket(d.ticket);
        }).catch(() => {
        });
        return () => {
            cancelled = true;
        };
    }, [channelID, isTicket, status]);

    useEffect(() => {
        let cancelled = false;
        let timer: NodeJS.Timeout | null = null;
        // Backoff between failed loads: doubles up to 10 s (local, so each retry sees the last value)
        let delay = 1000;
        let failures = 0;
        setLoadFailed(false);

        const load = async () => {
            if (cancelled) return;
            setLoadingMessages(true);
            setHasMore(true);
            setLoadingOlder(false);
            initialAutoScrollPending.current = true;
            try {
                apiFetch(`/v1/channel/${channelID}/members`)
                    .then((res: any) => {
                        if (res.success && res.members) {
                            setAllMembers(res.members.map((u: any) => ({...u, role: getHighestRole(u.role)})));
                        }
                    })
                    .catch(() => {
                    });

                const data: MsgWithID[] = await apiFetch(`/v1/messages/${channelID}?limit=${INITIAL_LIMIT}`);
                if (cancelled) return;
                setChat(data);
                setHasMore(Array.isArray(data) && data.length >= INITIAL_LIMIT);
                setLoadingMessages(false);
                setLoadFailed(false);
                delay = 1000;

                // Fetch supplemental data after messages succeed (best-effort)
                apiFetch(`/v1/channel/${channelID}`)
                    .then((d) => {
                        if (!cancelled) setChannelName(d.name);
                    })
                    .catch(() => {
                    });

                apiFetch(`/v1/settings/ticket-categories`)
                    .then((data: { categories?: any[] }) => {
                        if (!cancelled && Array.isArray(data.categories)) setAvailableCategories(data.categories);
                    })
                    .catch(() => {
                    });

                loadAvailable();

            } catch (e) {
                if (cancelled) return;
                // A short cut goes unnoticed behind the skeleton; a lasting one is said. Tried again either way
                if (++failures >= 2) setLoadFailed(true);
                timer = setTimeout(() => {
                    if (!cancelled) load();
                }, delay);
                delay = Math.min(delay * 2, 10000);
            }
        };

        load();

        if (lastReadFetched.current !== channelID) {
            lastReadFetched.current = channelID;
            apiFetch(`/v1/channel/${channelID}/read`).then((res: any) => {
                if (res.lastRead) {
                    setLastReadTimestamp(new Date(res.lastRead).getTime());
                } else {
                    setLastReadTimestamp(null);
                }
            }).catch(() => setLastReadTimestamp(null));
        }

        return () => {
            cancelled = true;
            if (timer) clearTimeout(timer);
        }
    }, [channelID, loadAttempt]);

    useEffect(() => {
        try {
            setChannelID(channelID);
        } catch {
        }
    }, [channelID, setChannelID]);

    // Becoming (or no longer being) the active manager changes the écoute's page
    const reloadTicketInfo = ticketInfo.load;
    useEffect(() => {
        if (!socket) return;
        const reload = () => void reloadTicketInfo();
        socket.on('permissionsUpdate', reload);
        return () => {
            socket.off('permissionsUpdate', reload);
        };
    }, [socket, reloadTicketInfo]);

    // The call's start, for its duration (#336): the écoute's, unless the call started or ended since
    // (`first`: the first event seen; when the écoute was already a call, it is the same call)
    const [voiceEvent, setVoiceEvent] = useState<{ voice: boolean; at: string; first: boolean } | null>(null);
    const loadedCall = ticket?.voice && ticket.voiceStartedAt ? String(ticket.voiceStartedAt) : null;
    const callStartedAt = !voiceEvent ? loadedCall
        : !voiceEvent.voice ? null
            : voiceEvent.first && loadedCall ? loadedCall : voiceEvent.at;
    useEffect(() => {
        if (!socket) return;
        const onVoice = (d: { channelId?: string; voice?: boolean }) => {
            if (d?.channelId !== channelID) return;
            const voice = d.voice !== false;
            setVoiceEvent(prev => prev?.voice === voice ? prev : {voice, at: new Date().toISOString(), first: !prev});
        };
        socket.on('ticketVoice', onVoice);
        return () => {
            socket.off('ticketVoice', onVoice);
        };
    }, [socket, channelID]);

    useEffect(() => {
        const el = messagesContainerRef.current;
        if (!el) return;
        if (loadingOlder) return;

        if (initialAutoScrollPending.current) {
            setTimeout(() => {
                const anchor = messagesListRef.current;
                if (anchor) {
                    anchor.scrollIntoView({behavior: 'auto', block: 'end'});
                } else if (messagesContainerRef.current) {
                    messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight;
                }
                initialAutoScrollPending.current = false;
                // after initial scroll, we are at bottom
                isAtBottomRef.current = true;
            }, 0);
            return;
        }

        if (isAtBottomRef.current) {
            setTimeout(() => {
                messagesListRef.current?.scrollIntoView({behavior: 'smooth', block: 'end'});
            }, 0);
        }
    }, [chat, loadingOlder]);

    // ---- Opened from a message link (?message=<id>, app/app/m/...): older messages are loaded
    // until it is there (2000 at most), then it is shown in the middle, highlighted a moment
    const searchParams = useSearchParams();
    const targetMessage = Number(searchParams.get("message")) || null;
    const jump = useRef<{target: number | null; pages: number}>({target: null, pages: 0});
    useEffect(() => {
        if (!targetMessage || loadingMessages) return;
        if (jump.current.target !== targetMessage) jump.current = {target: targetMessage, pages: 0};
        if (chat.some(m => m.id === targetMessage)) {
            // After the first scroll to the latest messages
            const timer = setTimeout(() => {
                initialAutoScrollPending.current = false;
                isAtBottomRef.current = false;
                const el = document.getElementById(`message-${targetMessage}`);
                el?.scrollIntoView({behavior: "smooth", block: "center"});
                el?.classList.add("message-jump");
                setTimeout(() => el?.classList.remove("message-jump"), 2600);
                // Done: a reload stays on the conversation, not on this message
                window.history.replaceState(null, "", window.location.pathname);
            }, 350);
            return () => clearTimeout(timer);
        }
        const oldest = chat[0]?.timestamp;
        if (!oldest || jump.current.pages >= 20) {
            if (jump.current.pages >= 20 || chat.length === 0) {
                toast.error("Ce message est trop ancien ou n'existe plus.");
                window.history.replaceState(null, "", window.location.pathname);
            }
            return;
        }
        jump.current.pages++;
        void apiFetch(`/v1/messages/${channelID}?limit=100&before=${oldest}`).then((data: MsgWithID[]) => {
            if (!Array.isArray(data) || data.length === 0) {
                setHasMore(false);
                jump.current.pages = 20;
                toast.error("Ce message n'existe plus.");
                window.history.replaceState(null, "", window.location.pathname);
                return;
            }
            setChat(prev => {
                const existing = new Set(prev.map(m => m.id));
                return [...data.filter(m => !existing.has(m.id)), ...prev];
            });
        }, () => undefined);
    }, [targetMessage, chat, loadingMessages, channelID]);

    const loadOlder = async () => {
        if (initialAutoScrollPending.current) return;
        if (loadingOlder || !hasMore || loadingMessages) return;
        const container = messagesContainerRef.current;
        const oldest = chat[0]?.timestamp;
        if (!container || !oldest) return;
        setLoadingOlder(true);
        const prevHeight = container.scrollHeight;
        try {
            const data: MsgWithID[] = await apiFetch(`/v1/messages/${channelID}?limit=${INITIAL_LIMIT}&before=${oldest}`);
            if (Array.isArray(data) && data.length > 0) {
                setChat(prev => {
                    const existingIds = new Set(prev.map(m => m.id));
                    const deduped = data.filter(m => !existingIds.has(m.id));
                    return [...deduped, ...prev];
                });
                setTimeout(() => {
                    if (!messagesContainerRef.current) return;
                    const newHeight = messagesContainerRef.current.scrollHeight;
                    messagesContainerRef.current.scrollTop = newHeight - prevHeight + messagesContainerRef.current.scrollTop;
                }, 0);
                if (data.length < INITIAL_LIMIT) setHasMore(false);
            } else {
                setHasMore(false);
            }
        } catch (e) {
            // ignore
        } finally {
            setLoadingOlder(false);
        }
    };

    useEffect(() => {
        const el = messagesContainerRef.current;
        if (!el) return;
        let ticking = false;
        let lastTop = el.scrollTop;
        const onScroll = () => {
            if (ticking) return;
            ticking = true;
            requestAnimationFrame(() => {
                ticking = false;
                if (initialAutoScrollPending.current) return;
                // update bottom state
                const distanceFromBottom = el.scrollHeight - (el.scrollTop + el.clientHeight);
                const wasAtBottom = isAtBottomRef.current;
                // Only scrolling up leaves the end: a message or a preview that makes the conversation
                // longer, or the way down to it, does not
                if (distanceFromBottom <= 100) isAtBottomRef.current = true;
                else if (el.scrollTop < lastTop) isAtBottomRef.current = false;
                lastTop = el.scrollTop;

                if (isAtBottomRef.current && !wasAtBottom) {
                    markChannelAsRead(channelID);
                    setLastReadTimestamp(null);
                }

                if (el.scrollTop < 250) {
                    loadOlder();
                }
            });
        };
        // initialize at-bottom state when attaching
        const initDistance = el.scrollHeight - (el.scrollTop + el.clientHeight);
        if (initDistance <= 100) isAtBottomRef.current = true;
        el.addEventListener('scroll', onScroll);
        return () => {
            el.removeEventListener('scroll', onScroll);
        };
    }, [hasMore, loadingOlder, loadingMessages, chat, channelID]);

    useEffect(() => {
        function generateSkeletons() {
            const approxItemHeight = 72;
            const viewportH = typeof window !== 'undefined' ? window.innerHeight : 800;
            const count = Math.max(6, Math.ceil(viewportH / approxItemHeight));
            const items = Array.from({length: count}).map(() => ({
                nameW: 20 + Math.random() * 30,
                line1W: 50 + Math.random() * 40,
                line2W: 30 + Math.random() * 60,
            }));
            setSkeletonItems(items);
        }

        if (loadingMessages) {
            generateSkeletons();
            window.addEventListener('resize', generateSkeletons);
            return () => window.removeEventListener('resize', generateSkeletons);
        }
    }, [loadingMessages]);

    const FormSchema = z.object({
        volunteer: z.object({
            // `message` works with zod 3 and 4
            id: z.string({
                message: "Merci de sélectionner un Bénévole Écoutant",
            }),
            name: z.string(),
        }),
    });

    const form = useForm<z.infer<typeof FormSchema>>({
        resolver: zodResolver(FormSchema),
    });

    /** Volunteers who may take this écoute now: present in the permanence, free, eligible. */
    function loadAvailable() {
        if (channelID === "1") return;
        apiFetch(`/v1/events/getAvailable?channelID=${channelID}`)
            .then((d: { id: string; name: string }[]) => {
                if (Array.isArray(d)) setAvailable(d.map(user => ({label: user.name, value: {id: user.id, name: user.name}})));
            })
            .catch(() => setAvailable([]));
    }

    function assign(data: z.infer<typeof FormSchema>) {
        if (!ticket?.id) {
            toast.error("L'écoute n'est pas encore chargée, réessayez dans un instant");
            return;
        }
        setAssigning(true);
        apiFetch(`/v1/tickets/assign`, {
            method: "POST",
            body: JSON.stringify({
                ticketID: ticket.id,
                assignmentID: data.volunteer.id
            }),
        }).then(res => {
            if (!res.success) throw new Error(res.error || "refused");
            toast.success(`L'écoute a été attribuée à ${data.volunteer.name}`);
            setTicket(prev => prev ? {...prev, assignedUserId: data.volunteer.id, statusName: "started"} : prev);
            setStatus(2);
            setAssignOpen(false);
            form.reset();
            socket?.emit('update');
        }).catch((e: Error) => {
            toast.error("L'écoute n'a pas été attribuée", {
                description: ({
                    "User cannot handle tickets": "Ce bénévole n'a pas les droits pour prendre une écoute.",
                    forbidden: "Vous n'avez pas le droit d'attribuer les écoutes.",
                    not_present: "Ce bénévole n'a pas rejoint la permanence.",
                    busy: "Ce bénévole est déjà en écoute : une seule à la fois.",
                } as Record<string, string>)[e.message] ?? errorText(e, "Réessayez dans un instant."),
            });
        }).finally(() => setAssigning(false));
    }

    const transmissionSchema = z.object({
        problematic: z.string().trim().min(1, "Décrivez la problématique de l'écoute"),
        observations: z.string().trim().min(1, "Notez vos observations"),
        info: z.string().optional(),
        categories: z.array(z.string()).min(1, "Choisissez au moins une catégorie"),
    });

    const transmissionForm = useForm<z.infer<typeof transmissionSchema>>({
        resolver: zodResolver(transmissionSchema),
        // Empty strings, not undefined: an untouched field then gets the message above, not zod's own
        defaultValues: {
            problematic: "",
            observations: "",
            info: "",
            categories: [],
        }
    });

    function transmission(data: z.infer<typeof transmissionSchema>) {
        apiFetch('/v1/tickets/transmission', {
            method: "POST",
            body: JSON.stringify({
                channelID,
                problematic: data.problematic,
                observations: data.observations,
                info: data.info,
                categories: data.categories,
            })
        }).then(res => {
            if (!res.success) throw new Error(res.error || "refused");
            toast.success("Transmission envoyée");
            setTransmissionOpen(false);
            setTimeout(() => {
                router.push("/app/chat")
                socket?.emit('update')
            }, 2000)
        }).catch((e: Error) => {
            toast.error("La transmission n'a pas été envoyée", {description: e.message === "forbidden" ? "Vous n'avez pas accès à cette écoute." : errorText(e, "Réessayez dans un instant.")});
        })
    }

    const roleOrderAndLabels: Record<string, string> = {
        admin: "Administrateur",
        bot: "Robot",
        manager: "Référent Bénévoles Écoutants",
        volunteer: "Bénévole Écoutant",
        training: "Bénévole en formation"
    };
    // Member list: each member sits under their highest configured role. The labels above are kept
    // for the default role names; any other (custom or renamed) role shows its own name.
    const NO_ROLE_GROUP = '';
    const roleWeight = new Map(configuredRoles.map(r => [r.name, r.weight]));
    const memberGroup = (role: string | string[]): string => {
        const names = (Array.isArray(role) ? role : String(role || '').split(','))
            .map(r => r.trim())
            .filter(r => roleWeight.has(r) && r !== 'none');
        if (!names.length) return NO_ROLE_GROUP;
        return names.reduce((best, r) => (roleWeight.get(r)! > roleWeight.get(best)! ? r : best));
    };
    const groupLabel = (group: string) => group === NO_ROLE_GROUP ? 'Membres' : (roleOrderAndLabels[group] || group);
    const groupIcon = (group: string) => {
        const name = configuredRoles.find(r => r.name === group)?.icon;
        return name ? (LucideIcons as any)[name] as React.ComponentType<{ className?: string }> | undefined : undefined;
    };

    // How long the écoute has been open, and its call (#336), under the écoute's toolbar
    const timers = ticket && (
        <TicketTimers className="basis-full justify-end" openedAt={ticket.createdAt} callStartedAt={callStartedAt}
                      closed={status === 3 || status === 4}/>
    );

    // min-w-0: the conversation shrinks to the room left by the members list. Without it, its
    // content set its width and the centred row spilled under the app's sidebar on 13" screens
    return (
        <MentionContext.Provider value={mentionContext}>
        <ChannelMentionContext.Provider value={channelRefs}>
        <div className="flex flex-row w-full min-w-0">
            <div className={cn("flex flex-col relative gap-4 flex-1 min-w-0", compact ? "h-full p-2" : "h-app p-3")} ref={rootDivRef}
                 data-dive-page={isTicket && !compact ? "" : undefined}>
                {directOther && (() => {
                    return (
                        // Who this conversation is with (not whether they are there: statuses show
                        // in a permanence's channel only, while it is on)
                        <header className="flex shrink-0 items-center gap-3 border-b px-2 pb-3">
                            <MemberProfileCard userId={directOther.id} name={directOther.username} image={directOther.image}
                                               side="bottom" className="flex min-w-0 items-center gap-3 p-1">
                                <Avatar className="h-9 w-9 shrink-0 rounded-lg border">
                                    <AvatarImage src={directOther.image || ""} alt=""/>
                                    <AvatarFallback className="rounded-lg bg-primary text-primary-foreground font-bold">
                                        {directOther.username.slice(0, 2).toUpperCase()}
                                    </AvatarFallback>
                                </Avatar>
                                <span className="truncate font-semibold"
                                      style={colorOf(directOther.role) ? {color: colorOf(directOther.role)!} : undefined}>
                                    {directOther.username}
                                </span>
                            </MemberProfileCard>
                            <DirectCallButton channelId={channelID} name={directOther.username}/>
                        </header>
                    );
                })()}
                {/* The conversation: a live log, so screen readers announce new messages */}
                <div className="flex flex-col flex-grow overflow-y-auto" ref={messagesContainerRef}
                     role="log" aria-live="polite" aria-relevant="additions" aria-label={`Messages${channelName ? ` : ${channelName}` : ""}`}
                     aria-busy={loadingMessages || loadingOlder}>
                    {/* Room for the toolbars floating above (none in a direct conversation, which has its header,
                        nor in the permanence's chat in a panel, whose voice channel is in the panel's header) */}
                    <div className={cn("shrink-0", isDirect || (compact && status === 0 && !isVolunteers && channelID !== "1") ? "h-2" : "h-2 md:h-28")}/>
                    {loadingMessages && loadFailed ? (
                        <LoadError className="my-8" title="Les messages n'ont pas pu être chargés"
                                   detail="Le serveur ne répond pas. Un nouvel essai part tout seul dans quelques secondes."
                                   onRetry={() => setLoadAttempt(n => n + 1)}/>
                    ) : loadingMessages ? (
                        <div className="flex flex-col gap-4 px-2 py-2">
                            {skeletonItems.map((item, i) => (
                                <div key={i} className="flex items-start gap-3">
                                    <Skeleton className="h-9 w-9 rounded-lg shrink-0"/>
                                    <div className="flex-1 space-y-2 py-1">
                                        <Skeleton className="h-4 max-w-[220px]" style={{width: `${item.nameW}%`}}/>
                                        <Skeleton className="h-4" style={{width: `${item.line1W}%`}}/>
                                        <Skeleton className="h-4" style={{width: `${item.line2W}%`}}/>
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <React.Fragment key="messages-list">
                            {loadingOlder && (
                                <div className="flex justify-center py-2">
                                    <Skeleton className="h-4 w-1/3"/>
                                </div>
                            )}
                            {chat.map(({author, content, timestamp, reactions, id, replyID, edited, undelivered, internal, system, attachments}, key) => {
                                // Notice from Solar (a trainee observing…): a line of the chat, nobody's message
                                if (system) {
                                    return (
                                        <div key={id} role="status"
                                             className="mx-auto my-3 flex max-w-xl items-start justify-center gap-2 px-3 text-center text-xs text-muted-foreground">
                                            <Info className="mt-px size-3.5 shrink-0" aria-hidden/>
                                            <p className="break-words">
                                                {content}
                                                <span className="ml-1.5 opacity-70">
                                                    {new Date(timestamp).toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit"})}
                                                </span>
                                            </p>
                                        </div>
                                    );
                                }
                                // Team note (identity revealed…): apart from the conversation, never seen by the person
                                if (internal) {
                                    return (
                                        <div key={id} role="note"
                                             className="mx-auto my-3 flex max-w-xl items-start gap-2 rounded-md border border-dashed border-destructive/40 px-3 py-2 text-sm">
                                            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden/>
                                            <div className="min-w-0">
                                                <p className="break-words">{content}</p>
                                                <p className="text-xs text-muted-foreground">
                                                    Note de l&apos;équipe, invisible pour la personne, le {new Date(timestamp).toLocaleString("fr-FR", {dateStyle: "short", timeStyle: "short"})}
                                                </p>
                                            </div>
                                        </div>
                                    );
                                }
                                const prevMessage = key > 0 ? chat[key - 1] : null
                                const nextMessage = key < chat.length - 1 ? chat[key + 1] : null
                                const currentDate = new Date(timestamp).getTime()
                                const prevDate = prevMessage ? new Date(prevMessage.timestamp).getTime() : null
                                const nextDate = nextMessage ? new Date(nextMessage.timestamp).getTime() : null

                                const isSameAuthorAsPrev = prevMessage && prevMessage.author.id === author.id
                                const isWithin10MinOfPrev = prevDate !== null && Math.abs(currentDate - prevDate) / 60000 < 10
                                const showAuthorInfo = !isSameAuthorAsPrev || !isWithin10MinOfPrev

                                const isSameAuthorAsNext = nextMessage && nextMessage.author.id === author.id
                                const isWithin10MinOfNext = nextDate !== null && Math.abs(nextDate - currentDate) / 60000 < 10
                                const isLastInBlock = !isSameAuthorAsNext || !isWithin10MinOfNext

                                const ref = replyID ? chat.find(m => m.id === replyID) : undefined;

                                const showUnreadBar = lastReadTimestamp && 
                                    currentDate > lastReadTimestamp && 
                                    (!prevDate || prevDate <= lastReadTimestamp) &&
                                    author.id !== session?.user.id;

                                return (
                                    <React.Fragment key={id}>
                                        {showUnreadBar && (
                                            <UnreadSeparator onSeen={() => setLastReadTimestamp(null)}/>
                                        )}
                                        <Message
                                            prevDate={prevDate as number}
                                            currentDate={currentDate}
                                            timestamp={timestamp}
                                            reactions={reactions as Reaction[]}
                                            isLastInBlock={isLastInBlock}
                                            showAuthorInfo={showAuthorInfo}
                                            isAuthor={author.id === session?.user.id}
                                            profilePicture={author.image}
                                            authorRole={author.role}
                                            authorName={author.name}
                                            authorColor={colorOf(author.role) ?? undefined}
                                            authorId={author.id}
                                            content={content}
                                            attachments={attachments}
                                            linkPreviews={status === 0}
                                            onPreviewShown={stayAtEnd}
                                            userID={session?.user.id as string}
                                            id={id as number}
                                            channelId={channelID}
                                            canManageMessages={canManageMessages}
                                            edited={edited}
                                            undelivered={undelivered}
                                            onReply={({id, authorName, content, timestamp}) => {
                                                setReplyTo({id, authorName, content, timestamp});
                                                setTimeout(() => textRef.current?.focus(), 0);
                                            }}
                                            replyTargetId={replyTo?.id}
                                            replyOf={ref ? {
                                                id: ref.id,
                                                authorName: ref.author.name,
                                                content: ref.content,
                                                image: ref.author.image
                                            } : undefined}
                                            readOnly={!!observation || status === 3 || status === 4}
                                        />
                                    </React.Fragment>
                                );
                            })}
                        </React.Fragment>
                    )}
                    <div className="pb-4"/>
                    <div ref={messagesListRef} className="h-px"/>
                </div>


                {
                    // Permanence chat (status 0): only its voice channel; the volunteers' chat has
                    // one too. Other channels: the écoute toolbar. The volunteers' chat and channel 1 can be
                    // emptied (#330); the permanence chat moves to the next permanence on its own
                    status === 0 ? (isVolunteers ? (
                        <div className={cn("absolute top-6 right-6 flex flex-row gap-2 z-20", TOOLBAR_ON_PHONES)}>
                            <PermanenceVoiceControls channelId={channelID} label="Vocal du chat bénévoles"/>
                            <PurgeChannelButton channelId={channelID}/>
                        </div>
                    ) : channelID === "1" ? (
                        <div className={cn("absolute top-6 right-6 flex flex-row gap-2 z-20", TOOLBAR_ON_PHONES)}>
                            <PurgeChannelButton channelId={channelID}/>
                        </div>
                    ) : !isDirect && !compact && (
                        // In a panel, the page around it has the presence, the trainees and the voice channel (in the panel's header)
                        <div className={cn("absolute right-6 flex flex-row flex-wrap justify-end gap-2 z-20 top-6 left-14 md:left-6", TOOLBAR_ON_PHONES)}>
                            <SpectatePanel channelId={channelID} state={spectate} reload={reloadSpectate}/>
                            <PermanencePresence/>
                            <PermanenceVoiceControls channelId={channelID}/>
                        </div>
                    )) : observation ? (
                        <div className={cn("absolute top-6 left-14 md:left-6 right-6 flex flex-row flex-wrap justify-end gap-2 z-20", TOOLBAR_ON_PHONES)}>
                            <ObservationBar request={observation} onEnded={reloadSpectate}/>
                            {timers}
                        </div>
                    ) :
                        // Wraps on narrow screens rather than running under the menu button
                        <div className={cn("absolute top-6 left-14 md:left-6 right-6 flex flex-row flex-wrap justify-end gap-2 z-20", TOOLBAR_ON_PHONES)}>
                            {/* The referent: back to « Suivi de permanence », the écoute shrinking into its card there */}
                            {canAttribute && !compact && (
                                <Button variant="outline" className="mr-auto" onClick={() => diveOut(router, channelID)}
                                        title="Revenir au Suivi de permanence">
                                    <ArrowLeft aria-hidden/> Suivi de permanence
                                </Button>
                            )}
                            <AlertDialog open={assignOpen} onOpenChange={(open) => {
                                setAssignOpen(open);
                                // Who joined or finished an écoute since the page was opened
                                if (open) loadAvailable();
                            }}>
                                <AlertDialogTrigger asChild>
                                    <Button
                                        className={channelID == "1" || status == 3 || status == 4 || !canAttribute ? "hidden" : "flex"}
                                        variant="outline" disabled={status == 3 || status == 4}>
                                        <UserRoundPlus/> Attribuer
                                    </Button>
                                </AlertDialogTrigger>
                                <AlertDialogContent>
                                    <AlertDialogHeader>
                                        <AlertDialogTitle>Merci de choisir le bénévole à
                                            attribuer</AlertDialogTitle>
                                    </AlertDialogHeader>
                                    <Form {...form}>
                                        <form onSubmit={form.handleSubmit(assign)} className="space-y-6">
                                            <FormField
                                                control={form.control}
                                                name="volunteer"
                                                render={({field}) => (
                                                    <FormItem className="flex flex-col">
                                                        <FormLabel>Bénévole Écoutant</FormLabel>
                                                        <Popover>
                                                            <PopoverTrigger asChild>
                                                                <FormControl>
                                                                    <Button
                                                                        variant="outline"
                                                                        role="combobox"
                                                                        className={cn(
                                                                            "w-[350px] justify-between",
                                                                            !field.value && "text-muted-foreground"
                                                                        )}
                                                                    >
                                                                        {field.value
                                                                            ? available.find(
                                                                                (available) => available.value.name === field.value.name
                                                                            )?.label
                                                                            : "Sélectionner le bénévole"}
                                                                        <ChevronsUpDown className="opacity-50"/>
                                                                    </Button>
                                                                </FormControl>
                                                            </PopoverTrigger>
                                                            <PopoverContent className="w-[350px] p-0">
                                                                <Command>
                                                                    <CommandInput
                                                                        placeholder="Rechercher un bénévole..."
                                                                        className="h-9"
                                                                    />
                                                                    <CommandList>
                                                                        <CommandEmpty>
                                                                            {available.length === 0
                                                                                ? "Aucun bénévole disponible : les bénévoles doivent rejoindre la permanence et ne pas être déjà en écoute."
                                                                                : "Aucun bénévole trouvé"}
                                                                        </CommandEmpty>
                                                                        <CommandGroup>
                                                                            {available.map((available) => (
                                                                                <CommandItem
                                                                                    value={available.label}
                                                                                    key={available.value.id}
                                                                                    onSelect={() => {
                                                                                        form.setValue("volunteer", available.value)
                                                                                    }}
                                                                                >
                                                                                    {available.label}
                                                                                    <Check
                                                                                        className={cn(
                                                                                            "ml-auto",
                                                                                            available.value === field.value
                                                                                                ? "opacity-100"
                                                                                                : "opacity-0"
                                                                                        )}
                                                                                    />
                                                                                </CommandItem>
                                                                            ))}
                                                                        </CommandGroup>
                                                                    </CommandList>
                                                                </Command>
                                                            </PopoverContent>
                                                        </Popover>
                                                        <FormDescription>
                                                            Seuls les bénévoles présents à la permanence et libres sont proposés.
                                                            Le bénévole aura ensuite accès à l'écoute.
                                                        </FormDescription>
                                                        <FormMessage/>
                                                    </FormItem>
                                                )}
                                            />

                                            <AlertDialogFooter>
                                                <AlertDialogCancel>Annuler</AlertDialogCancel>
                                                <Button type="submit" disabled={assigning}>Valider</Button>
                                            </AlertDialogFooter>
                                        </form>
                                    </Form>
                                </AlertDialogContent>
                            </AlertDialog>

                            {/* Voice: the écoute's one-to-one call */}
                            {channelID !== "1" && ticket && (
                                <TicketVoiceControls
                                    channelId={channelID}
                                    status={status}
                                    voice={!!ticket.voice}
                                    assignedUserId={ticket.assignedUserId}
                                    currentUserId={session?.user?.id}
                                    label={`Écoute ${String(ticket.id).padStart(5, "0")}`}
                                    manager={canAttribute}
                                    supportAt={ticket.voiceSupportAt ? String(ticket.voiceSupportAt) : null}
                                />
                            )}

                            <AlertDialog>
                                <AlertDialogTrigger asChild>
                                    <Button
                                        className={channelID == "1" || status == 3 || status == 4 ? "hidden" : "flex"}
                                        variant="destructive" disabled={status == 3 || status == 4}>
                                        <MessageCircleOff/> Fermer l'écoute
                                    </Button>
                                </AlertDialogTrigger>
                                <AlertDialogContent>
                                    <AlertDialogHeader>
                                        <AlertDialogTitle>Fermer l&apos;écoute ?</AlertDialogTitle>
                                        <AlertDialogDescription>
                                            La fermeture d&apos;une écoute est irréversible. Pour simplement retourner au
                                            chat de permanence, utilisez le menu latéral.
                                        </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    {canAttribute && ticket && !ticket.assignedUserId && (
                                        <div className="space-y-2 rounded-md border p-3 text-sm">
                                            <p>
                                                Personne n&apos;a été attribué à cette écoute : elle sera archivée directement,
                                                sans transmission, avec votre nom.
                                            </p>
                                            <Label htmlFor="close-reason">Motif (facultatif)</Label>
                                            <Textarea id="close-reason" rows={2} maxLength={500} value={closeReason}
                                                      placeholder="Ex. : la personne est partie avant la prise en charge"
                                                      onChange={(e) => setCloseReason(e.target.value)}/>
                                        </div>
                                    )}
                                    <AlertDialogFooter>
                                        <AlertDialogCancel>Annuler</AlertDialogCancel>
                                        {/* Red, as irreversible: through asChild the dialog's own (green) classes won */}
                                        <AlertDialogAction className={buttonVariants({variant: "destructive"})} onClick={() => {
                                                const archive = canAttribute && !!ticket && !ticket.assignedUserId;
                                                apiFetch('/v1/tickets/close', {
                                                    method: 'POST',
                                                    body: JSON.stringify({
                                                        channelID: channelID,
                                                        ...(archive ? {withoutTransmission: true, reason: closeReason.trim() || undefined} : {}),
                                                    })
                                                }).then(res => {
                                                    if (!res.success) throw new Error(res.error || "refused");
                                                    // Archived: no transmission to write
                                                    setStatus(archive ? 4 : 3)
                                                    setCloseReason("")
                                                    if (archive) toast.success("Écoute fermée et archivée");
                                                    socket?.emit('update')
                                                }).catch(() => toast.error("L'écoute n'a pas été fermée"))
                                            }}>
                                                Fermer l&apos;écoute
                                        </AlertDialogAction>
                                    </AlertDialogFooter>
                                </AlertDialogContent>
                            </AlertDialog>

                            <AlertDialog open={transmissionOpen} onOpenChange={setTransmissionOpen}>
                                <AlertDialogTrigger asChild>
                                    <Button className={channelID == "1" || status !== 3 ? "hidden" : "flex"}
                                            variant="outline" disabled={status !== 3}>
                                        <NotebookPen/> Transmission
                                    </Button>
                                </AlertDialogTrigger>
                                <AlertDialogContent>
                                    <AlertDialogHeader>
                                        <AlertDialogTitle>Merci de remplir la fiche de
                                            transmission</AlertDialogTitle>
                                    </AlertDialogHeader>
                                    <Form {...transmissionForm}>
                                        <form onSubmit={transmissionForm.handleSubmit(transmission)}
                                              className="space-y-6">
                                            <FormField
                                                control={transmissionForm.control}
                                                name="problematic"
                                                render={({field}) => (
                                                    <FormItem className="flex flex-col">
                                                        <FormLabel>Problématique de l'écoute* :</FormLabel>
                                                        <FormControl>
                                                            <Textarea
                                                                placeholder="Problématique..."
                                                                className="resize-none"
                                                                {...field}
                                                            />
                                                        </FormControl>
                                                        <FormMessage/>
                                                    </FormItem>
                                                )}
                                            />
                                            <FormField
                                                control={transmissionForm.control}
                                                name="observations"
                                                render={({field}) => (
                                                    <FormItem className="flex flex-col">
                                                        <FormLabel>Observations générales* :</FormLabel>
                                                        <FormControl>
                                                            <Textarea
                                                                placeholder="Observations..."
                                                                className="resize-none"
                                                                {...field}
                                                            />
                                                        </FormControl>
                                                        <FormMessage/>
                                                    </FormItem>
                                                )}
                                            />
                                            <FormField
                                                control={transmissionForm.control}
                                                name="info"
                                                render={({field}) => (
                                                    <FormItem className="flex flex-col">
                                                        <FormLabel>Informations supplémentaires (optionnel)
                                                            :</FormLabel>
                                                        <FormControl>
                                                            <Textarea
                                                                placeholder="Informations..."
                                                                className="resize-none"
                                                                {...field}
                                                            />
                                                        </FormControl>
                                                        <FormMessage/>
                                                    </FormItem>
                                                )}
                                            />

                                            <FormField
                                                control={transmissionForm.control}
                                                name="categories"
                                                render={({field}) => (
                                                    <FormItem className="flex flex-col">
                                                        <FormLabel>Catégories de l'écoute* :</FormLabel>
                                                        <Popover>
                                                            <PopoverTrigger asChild>
                                                                <FormControl>
                                                                    <Button
                                                                        variant="outline"
                                                                        role="combobox"
                                                                        className={cn(
                                                                            "w-full justify-between h-auto min-h-10",
                                                                            !field.value?.length && "text-muted-foreground"
                                                                        )}
                                                                    >
                                                                        <div className="flex flex-wrap gap-1">
                                                                            {field.value?.length > 0 ? (
                                                                                field.value.map((val: string) => (
                                                                                    <Badge key={val} variant="secondary"
                                                                                           className="mr-1">
                                                                                        {val}
                                                                                    </Badge>
                                                                                ))
                                                                            ) : (
                                                                                "Sélectionner les catégories..."
                                                                            )}
                                                                        </div>
                                                                        <ChevronsUpDown
                                                                            className="ml-2 h-4 w-4 shrink-0 opacity-50"/>
                                                                    </Button>
                                                                </FormControl>
                                                            </PopoverTrigger>
                                                            <PopoverContent
                                                                className="w-[--radix-popover-trigger-width] p-0">
                                                                <Command>
                                                                    <CommandInput
                                                                        placeholder="Rechercher une catégorie..."/>
                                                                    <CommandList>
                                                                        <CommandEmpty>Aucune catégorie
                                                                            trouvée.</CommandEmpty>
                                                                        <CommandGroup>
                                                                            {availableCategories.map((item) => (
                                                                                <CommandItem
                                                                                    key={item}
                                                                                    value={item}
                                                                                    onSelect={() => {
                                                                                        const newValue = field.value?.includes(item)
                                                                                            ? field.value.filter((v: string) => v !== item)
                                                                                            : [...(field.value || []), item];
                                                                                        field.onChange(newValue);
                                                                                    }}
                                                                                >
                                                                                    <Check
                                                                                        className={cn(
                                                                                            "mr-2 h-4 w-4",
                                                                                            field.value?.includes(item) ? "opacity-100" : "opacity-0"
                                                                                        )}
                                                                                    />
                                                                                    {item}
                                                                                </CommandItem>
                                                                            ))}
                                                                        </CommandGroup>
                                                                    </CommandList>
                                                                </Command>
                                                            </PopoverContent>
                                                        </Popover>
                                                        <FormDescription>
                                                            Sélectionnez une ou plusieurs catégories correspondant à
                                                            l'échange.
                                                        </FormDescription>
                                                        <FormMessage/>
                                                    </FormItem>
                                                )}
                                            />

                                            <AlertDialogFooter>
                                                <AlertDialogCancel>Annuler</AlertDialogCancel>
                                                <Button type="submit" disabled={transmissionForm.formState.isSubmitting}>Envoyer</Button>
                                            </AlertDialogFooter>
                                        </form>
                                    </Form>
                                </AlertDialogContent>
                            </AlertDialog>

                            {/* The active managers have it as a side bar */}
                            {!canAttribute && <TicketInfoDialog channelId={channelID}/>}
                            {timers}
                        </div>
                }

                <div className="sticky bottom-0">
                    {/* Feedback Form for closed tickets */}

                    {replyTo && (
                        <div
                            className="flex items-start justify-between gap-2 mb-2 p-2 rounded-md border border-blue-300 bg-blue-50 text-blue-900">
                            <div className="flex flex-col text-sm">
                                <span className="font-medium">Répondre à {replyTo.authorName}</span>
                                <span className="truncate max-w-[70vw] text-blue-800">{replyTo.content}</span>
                            </div>
                            <Button variant="ghost" size="icon" onClick={() => setReplyTo(null)}
                                    aria-label="Annuler la réponse">
                                <X/>
                            </Button>
                        </div>
                    )}

                    {(typingUsers.length > 0) && (
                        <div
                            className="mb-2 px-3 py-1 bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm rounded-full shadow-sm border border-gray-200 dark:border-gray-700 flex items-center gap-2 text-xs text-gray-700 dark:text-gray-200">
                            <div className="flex -space-x-2">
                                {typingUsers.slice(0, 3).map(u => (
                                    <Avatar key={u.id}
                                            className="h-5 w-5 rounded-full border border-white dark:border-gray-800">
                                        <AvatarImage src={u.image || ""} alt={u.name}/>
                                        <AvatarFallback
                                            className="rounded-full bg-primary text-[6px] text-primary-foreground font-bold">
                                            {u.name?.slice(0, 2).toUpperCase() || "US"}
                                        </AvatarFallback>
                                    </Avatar>
                                ))}
                            </div>
                            <span className="whitespace-nowrap">
                                    {(() => {
                                        const names = typingUsers.map(u => u.name).filter(Boolean);
                                        if (names.length === 1) return `${names[0]} est entrain d\'écrire...`;
                                        if (names.length === 2) return `${names[0]} et ${names[1]} sont entrain d\'écrire...`;
                                        return `${names[0]}, ${names[1]} et ${names.length - 2} autres sont entrain d\'écrire...`;
                                    })()}
                                </span>
                            <div className="flex items-center gap-1 ml-1">
                                <span aria-hidden className="inline-block rounded-full bg-gray-400 animate-opacityPulse1 w-2 h-2"/>
                                <span aria-hidden className="inline-block rounded-full bg-gray-400 animate-opacityPulse2 w-2 h-2"/>
                                <span aria-hidden className="inline-block rounded-full bg-gray-400 animate-opacityPulse3 w-2 h-2"/>
                            </div>
                        </div>
                    )}

                    {observation ? (
                        <p className="w-full rounded-md border border-dashed px-4 py-3 text-center text-sm text-muted-foreground">
                            Vous observez cette écoute en lecture seule : vous ne pouvez pas écrire ni réagir.
                        </p>
                    ) : (
                    <>
                    {takesImages && <AttachmentDraftStrip drafts={attachmentDrafts.drafts} onRemove={attachmentDrafts.remove}/>}
                    <form ref={formRef} onSubmit={(e) => sendForm(e)}
                          onDragOver={takesImages ? (e) => {
                              if (![...e.dataTransfer.types].includes("Files")) return;
                              e.preventDefault();
                              setDragOver(true);
                          } : undefined}
                          onDragLeave={takesImages ? () => setDragOver(false) : undefined}
                          onDrop={takesImages ? (e) => {
                              if (!e.dataTransfer.files.length) return;
                              e.preventDefault();
                              setDragOver(false);
                              attachmentDrafts.add(e.dataTransfer.files);
                          } : undefined}
                          className={cn('flex flex-row flex-wrap w-full gap-x-1 sm:gap-x-2 items-center rounded-lg sm:flex-nowrap', dragOver && 'ring-2 ring-primary ring-offset-2')}>
                        <Button type="button" variant="ghost" size="icon" className="sm:hidden" aria-expanded={toolsOpen} aria-controls="message-tools"
                                aria-label={toolsOpen ? "Masquer les options du message" : "GIF, image, envoi programmé"}
                                disabled={status == 3 || status == 4} onClick={() => setToolsOpen(o => !o)}>
                            <Plus className={cn("transition-transform", toolsOpen && "rotate-45")} aria-hidden/>
                        </Button>
                        {/* min-w-0: the box sizes itself to its text (field-sizing), placeholder included; without
                            it, a long placeholder widened the row until WebKit laid it out again on hover */}
                        <div className="relative flex-1 min-w-0">
                            {showChannelList && channelPick && (
                                <ul id="channel-suggestions" role="listbox" aria-label="Mentionner un salon"
                                    style={{bottom: "calc(100% + 0.5rem)"}}
                                    className="absolute left-0 w-72 max-w-full max-h-72 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md z-30">
                                    <li role="presentation" className="px-2 pb-1 pt-0.5 text-xs text-muted-foreground">Salons</li>
                                    {channelCandidates.map((c, i) => (
                                        <li key={c.id} id={"channel-" + c.id} role="option" aria-selected={i === channelPick.index}
                                            onMouseDown={(e) => {
                                                // Keeps the focus in the box
                                                e.preventDefault();
                                                pickChannel(c);
                                            }}
                                            onMouseEnter={() => setChannelPick({...channelPick, index: i})}
                                            className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm", i === channelPick.index && "bg-accent text-accent-foreground")}>
                                            <Hash className="size-4 shrink-0 text-muted-foreground" aria-hidden/>
                                            <span className="truncate">{c.name}</span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {showEmojiList && emojiPick && (
                                <ul id="emoji-suggestions" role="listbox" aria-label={`Émojis correspondant à :${emojiPick.query}`}
                                    style={{bottom: "calc(100% + 0.5rem)"}}
                                    className="absolute left-0 w-72 max-w-full max-h-72 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md z-30">
                                    <li role="presentation" className="px-2 pb-1 pt-0.5 text-xs text-muted-foreground">
                                        Émojis correspondant à <span className="font-medium text-foreground">:{emojiPick.query}</span>
                                    </li>
                                    {emojiCandidates.map((c, i) => (
                                        <li key={c.name} id={"emoji-" + c.name} role="option" aria-selected={i === emojiPick.index}
                                            onMouseDown={(e) => {
                                                // Keeps the focus in the box
                                                e.preventDefault();
                                                pickEmoji(c.emoji);
                                            }}
                                            onMouseEnter={() => setEmojiPick({...emojiPick, index: i})}
                                            className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm", i === emojiPick.index && "bg-accent text-accent-foreground")}>
                                            <span className="w-6 text-center text-lg leading-none" aria-hidden>{c.emoji}</span>
                                            <span className="truncate">:{c.name}:</span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {mention && mentionCandidates.length > 0 && (
                                <ul id="mention-suggestions" role="listbox" aria-label="Mentionner un membre"
                                    style={{bottom: "calc(100% + 0.5rem)"}}
                                    className="absolute left-0 w-64 max-w-full max-h-72 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md z-30">
                                    {mentionCandidates.map((m, i) => (
                                        <li key={m.id} id={"mention-" + m.id} role="option" aria-selected={i === mention.index}
                                            onMouseDown={(e) => {
                                                // Keeps the focus in the box
                                                e.preventDefault();
                                                pickMention(m);
                                            }}
                                            onMouseEnter={() => setMention({...mention, index: i})}
                                            className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm", i === mention.index && "bg-accent text-accent-foreground")}>
                                            <Avatar className="h-6 w-6 rounded-md">
                                                <AvatarImage src={m.image || ""} alt=""/>
                                                <AvatarFallback className="rounded-md bg-primary text-[10px] font-bold text-primary-foreground">
                                                    {m.username.slice(0, 2).toUpperCase()}
                                                </AvatarFallback>
                                            </Avatar>
                                            <span className="truncate">{m.username}</span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {/* The mentions picked so far, coloured as on Discord: the same text, laid out the same
                                way behind the box, with only the mentions visible */}
                            {mentionSegments.some(seg => seg.id) && (
                                <div aria-hidden ref={mentionLayerRef}
                                     className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words rounded-lg border border-transparent p-2 text-base text-transparent md:text-sm">
                                    {mentionSegments.map((seg, i) => seg.id
                                        ? <span key={i} className="rounded-sm bg-primary/25 text-primary">{seg.text}</span>
                                        : <span key={i}>{seg.text}</span>)}
                                    {"\u200b"}
                                </div>
                            )}
                            {/* The browser's own spell checker underlines mistakes: drafts never leave Solar (#260) */}
                            <Textarea
                                placeholder={`Envoyer un message dans ${channelName}`}
                                aria-label={`Message${channelName ? ` dans ${channelName}` : ""}`}
                                onChange={(e) => {
                                    let value = e.target.value;
                                    let caret = e.target.selectionStart ?? value.length;
                                    // ":name:" just closed: its emoji, the caret right after it
                                    // or a smiley (";)" → 😉) once the space after it is typed
                                    const done = (shortcodes ? completeShortcode(value.slice(0, caret), shortcodes) : null)
                                        ?? completeEmoticon(value.slice(0, caret));
                                    if (done !== null) {
                                        value = done + value.slice(caret);
                                        caret = done.length;
                                        const at = caret;
                                        requestAnimationFrame(() => textRef.current?.setSelectionRange(at, at));
                                    }
                                    setCurrentMsg(value)
                                    updateMention(value, caret)
                                    updateChannel(value, caret)
                                    updateEmoji(value, caret)
                                    sendTyping()
                                }}
                                role="combobox"
                                aria-expanded={(!!mention && mentionCandidates.length > 0) || showEmojiList || showChannelList}
                                aria-controls={showChannelList ? "channel-suggestions" : showEmojiList ? "emoji-suggestions" : canMention ? "mention-suggestions" : undefined}
                                aria-activedescendant={showChannelList && channelCandidates[channelPick!.index]
                                    ? "channel-" + channelCandidates[channelPick!.index].id
                                    : showEmojiList && emojiCandidates[emojiPick!.index]
                                    ? "emoji-" + emojiCandidates[emojiPick!.index].name
                                    : mention && mentionCandidates[mention.index] ? "mention-" + mentionCandidates[mention.index].id : undefined}
                                disabled={status == 3 || status == 4}
                                ref={textRef}
                                onPaste={takesImages ? (e) => {
                                    // An image pasted (a screenshot, a copied picture) is attached; text pastes as usual
                                    if (!e.clipboardData.files.length) return;
                                    e.preventDefault();
                                    attachmentDrafts.add(e.clipboardData.files);
                                } : undefined}
                                onKeyDown={(e) => {
                                    // Backspace right after a picked "@Name" or "#Salon": the whole block goes, as on Discord
                                    if (e.key === "Backspace" && !e.nativeEvent.isComposing && !e.altKey && !e.ctrlKey && !e.metaKey) {
                                        const box = e.currentTarget;
                                        if (box.selectionStart === box.selectionEnd) {
                                            let offset = 0;
                                            for (const seg of mentionSegments) {
                                                const segEnd = offset + seg.text.length;
                                                if (seg.id && segEnd === box.selectionStart) {
                                                    e.preventDefault();
                                                    const next = currentMsg.slice(0, offset) + currentMsg.slice(segEnd);
                                                    const name = seg.text.slice(1);
                                                    // The pick is forgotten once its text is gone everywhere
                                                    if (!next.includes(seg.text)) {
                                                        if (seg.text.startsWith("@")) setPickedMentions(prev => {
                                                            const m = new Map(prev);
                                                            m.delete(name);
                                                            return m;
                                                        });
                                                        else setPickedChannels(prev => {
                                                            const m = new Map(prev);
                                                            m.delete(name);
                                                            return m;
                                                        });
                                                    }
                                                    setCurrentMsg(next);
                                                    const at = offset;
                                                    requestAnimationFrame(() => box.setSelectionRange(at, at));
                                                    return;
                                                }
                                                offset = segEnd;
                                            }
                                        }
                                    }
                                    // The channel suggestions of "#": the same keys as the mentions'
                                    if (showChannelList && channelPick) {
                                        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                                            e.preventDefault();
                                            const step = e.key === "ArrowDown" ? 1 : -1;
                                            setChannelPick({...channelPick, index: (channelPick.index + step + channelCandidates.length) % channelCandidates.length});
                                            return;
                                        }
                                        if ((e.key === "Enter" || e.key === "Tab") && !e.nativeEvent.isComposing) {
                                            e.preventDefault();
                                            pickChannel(channelCandidates[channelPick.index] ?? channelCandidates[0]);
                                            return;
                                        }
                                        if (e.key === "Escape") {
                                            e.preventDefault();
                                            setChannelPick(null);
                                            return;
                                        }
                                    }
                                    // The emoji suggestions of ":": the same keys as the mentions'
                                    if (showEmojiList && emojiPick) {
                                        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                                            e.preventDefault();
                                            const step = e.key === "ArrowDown" ? 1 : -1;
                                            setEmojiPick({...emojiPick, index: (emojiPick.index + step + emojiCandidates.length) % emojiCandidates.length});
                                            return;
                                        }
                                        if ((e.key === "Enter" || e.key === "Tab") && !e.nativeEvent.isComposing) {
                                            e.preventDefault();
                                            pickEmoji((emojiCandidates[emojiPick.index] ?? emojiCandidates[0]).emoji);
                                            return;
                                        }
                                        if (e.key === "Escape") {
                                            e.preventDefault();
                                            setEmojiPick(null);
                                            return;
                                        }
                                    }
                                    // The suggestions of "@": arrows to choose, Enter or Tab to pick, Escape to close
                                    if (mention && mentionCandidates.length) {
                                        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                                            e.preventDefault();
                                            const step = e.key === "ArrowDown" ? 1 : -1;
                                            setMention({...mention, index: (mention.index + step + mentionCandidates.length) % mentionCandidates.length});
                                            return;
                                        }
                                        if ((e.key === "Enter" || e.key === "Tab") && !e.nativeEvent.isComposing) {
                                            e.preventDefault();
                                            pickMention(mentionCandidates[mention.index] ?? mentionCandidates[0]);
                                            return;
                                        }
                                        if (e.key === "Escape") {
                                            e.preventDefault();
                                            setMention(null);
                                            return;
                                        }
                                    }
                                    // Enter sends, Shift+Enter goes to a new line; never while an input
                                    // method is still composing a word
                                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                                        e.preventDefault();
                                        formRef.current?.requestSubmit();
                                    }
                                }}
                                spellCheck
                                lang="fr"
                                value={currentMsg}
                                onScroll={(e) => {
                                    if (mentionLayerRef.current) mentionLayerRef.current.scrollTop = e.currentTarget.scrollTop;
                                }}
                                className={cn("relative w-full min-w-0 flex flex-row outline-main outline-1 p-2 rounded-lg resize-none",
                                    // The coloured mentions show through; the typed text stays on top
                                    mentionSegments.some(seg => seg.id) && "bg-transparent dark:bg-transparent")}
                            />
                        </div>

                        {/* Phones: under the box, and only once asked for: beside it they left it a few words wide */}
                        <div id="message-tools" className={cn("sm:contents", toolsOpen ? "order-last flex basis-full justify-around pt-1" : "hidden")}>
                        {/* Not on phones: their keyboard has its own emoji */}
                        <Popover onOpenChange={setEmojiOpen} open={emojiOpen}>
                            <PopoverTrigger asChild>
                                <Button type="button" variant="ghost" size="icon" className="hidden sm:inline-flex" aria-label="Insérer un emoji" disabled={status == 3 || status == 4}>
                                    <Laugh aria-hidden/>
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-fit p-0">
                                <EmojiPicker
                                    className="h-[430px] max-h-(--radix-popover-content-available-height)"
                                    onEmojiSelect={({emoji}) => {
                                        if (currentMsg.length > 0) setCurrentMsg(currentMsg + ' ' + emoji);
                                        else setCurrentMsg(emoji);
                                        setEmojiOpen(false);
                                        textRef.current?.focus();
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

                        <Popover onOpenChange={setGifOpen} open={gifOpen}>
                            <PopoverTrigger asChild>
                                <Button type="button" variant="ghost" size="icon" aria-label="Insérer un GIF" disabled={status == 3 || status == 4}>
                                    <TvMinimalPlay aria-hidden/>
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-fit p-0">
                                {/* KLIPY (Tenor's API closed in June 2026): called from the browser and its GIFs loaded
                                    directly, as its terms require; strictest content filter, French searches */}
                                <GifPicker provider={gifProvider}
                                           onGifClick={(gif) => {
                                               sendMessage(gif.imageUrl)
                                               setGifOpen(false);
                                           }}/>
                            </PopoverContent>
                        </Popover>

                        {takesImages && (
                            <AttachButton onFiles={attachmentDrafts.add} disabled={attachmentDrafts.drafts.length >= MAX_ATTACHMENTS}/>
                        )}
                        {canSchedule && (
                            <ScheduleButton disabled={!currentMsg.trim() || attachmentDrafts.drafts.length > 0} onSchedule={scheduleDraft}/>
                        )}
                        </div>
                        <Button type="submit" variant="ghost" size="icon" aria-label="Envoyer le message" disabled={status == 3 || status == 4}>
                            <Send aria-hidden/>
                        </Button>
                    </form>
                    </>
                    )}
                    {canSchedule && <ScheduledList list={scheduled.list} cancel={id => void scheduled.cancel(id)} names={memberNames}/>}
                    <MentionWarningDialog targets={quietMentions} canSchedule={canSchedule}
                                          onCancel={() => setQuietMentions(null)}
                                          onSend={() => {
                                              setQuietMentions(null);
                                              void sendDraft(currentMsg);
                                          }}
                                          onSchedule={at => {
                                              setQuietMentions(null);
                                              void scheduleDraft(at);
                                          }}/>
                </div>
            </div>

            {/* An écoute (#331): the conversation alone for its volunteer and the trainees; the
                écoute's information as a side bar for the active managers */}
            {status !== 0 && !isDirect && !isVolunteers && channelID !== "1" ? (
                canAttribute ? <TicketInfoPanel channelId={channelID} info={ticketInfo.info} failed={ticketInfo.failed}/> : null
            ) : (
            /* Not in a private conversation: always the same two people */
            <div className={cn("hidden flex-col justify-start h-app w-80 shrink-0 p-6 gap-3 border-l-main border-l", !isDirect && !compact && "lg:flex")}>
                <div>
                    <div className="flex items-center justify-between gap-2">
                        <h3 className="scroll-m-20 text-2xl font-semibold tracking-tight truncate">{channelName}</h3>
                        {!isDirect && !isVolunteers && (
                        <Dialog open={eventDialogOpen} onOpenChange={(open) => {
                            setEventDialogOpen(open);
                            if (open) fetchEventInfo();
                        }}>
                            <DialogTrigger asChild>
                                <Button variant="ghost" size="icon" className="shrink-0 h-8 w-8" aria-label="Planning de l'événement">
                                    <Info className="h-4 w-4" aria-hidden/>
                                </Button>
                            </DialogTrigger>
                            <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
                                <DialogHeader>
                                    <DialogTitle>Planning de l'événement</DialogTitle>
                                </DialogHeader>
                                {loadingEvent ? (
                                    <div className="flex flex-col gap-2">
                                        <Skeleton className="h-20 w-full"/>
                                        <Skeleton className="h-20 w-full"/>
                                    </div>
                                ) : eventInfo ? (
                                    <div className="space-y-6">
                                        <div>
                                            <h4 className="text-lg font-bold">{eventInfo.title}</h4>
                                            <p className="text-sm text-muted-foreground">{eventInfo.description}</p>
                                        </div>

                                        <div className="space-y-4">
                                            {eventInfo.roleSlots.map((slot) => (
                                                <div key={slot.id} className="border rounded-lg p-4">
                                                    <div className="flex justify-between items-center mb-3">
                                                        <h5 className="font-semibold capitalize">
                                                            {roleOrderAndLabels[slot.role] || slot.role}
                                                            {(slot.startsAt || slot.part) && (() => {
                                                                const {from, to} = slotHours(slot, new Date(eventInfo.start), new Date(eventInfo.end));
                                                                return ` — ${format(from, "HH'h'mm")}-${format(to, "HH'h'mm")}`;
                                                            })()}
                                                        </h5>
                                                        <Badge variant="outline">
                                                            {slot.registrationsCount} / {slot.goalCount}
                                                        </Badge>
                                                    </div>
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                        {slot.registrations.map((reg) => {
                                                            const user = reg.user;
                                                            if (!user) return null;
                                                            const isOnline = onlineUsers.some(u => u.id === user.id);
                                                            const isAvailableForListening = !user.hasActiveTicket;

                                                            return (
                                                                <div key={reg.id}
                                                                     className="flex items-center gap-2 p-2 rounded-md bg-muted/50">
                                                                    <Avatar className="h-8 w-8">
                                                                        <AvatarImage src={user.image || ""}/>
                                                                        <AvatarFallback>
                                                                            {user.name?.slice(0, 2).toUpperCase()}
                                                                        </AvatarFallback>
                                                                    </Avatar>
                                                                    <div className="flex flex-col min-w-0">
                                                                        <span
                                                                            className="text-sm font-medium truncate">{user.name}</span>
                                                                        <div className="flex gap-1.5 items-center">
                                                                            {presenceShown && <>
                                                                                <span className={cn(
                                                                                    "w-2 h-2 rounded-full",
                                                                                    isOnline ? "bg-green-500" : "bg-gray-400"
                                                                                )}/>
                                                                                <span
                                                                                    className="text-[10px] text-muted-foreground uppercase">
                                                                                    {isOnline ? "En ligne" : "Hors ligne"}
                                                                                </span>
                                                                                <span
                                                                                    className="text-muted-foreground">·</span>
                                                                            </>}
                                                                            <Badge
                                                                                variant={isAvailableForListening ? "default" : "secondary"}
                                                                                className={cn("px-1 py-0 text-[9px] h-3.5 leading-none", isAvailableForListening && "bg-green-600 hover:bg-green-700 text-white border-transparent")}>
                                                                                {isAvailableForListening ? "Disponible" : "En écoute"}
                                                                            </Badge>
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                        {slot.registrations.length === 0 && (
                                                            <p className="text-xs text-muted-foreground italic col-span-full">
                                                                Aucun inscrit pour ce créneau
                                                            </p>
                                                        )}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ) : (
                                    <p className="text-center py-8 text-muted-foreground">
                                        Aucun événement de planning n'est associé à ce salon.
                                    </p>
                                )}
                            </DialogContent>
                        </Dialog>
                        )}
                    </div>
                    <small className="text-sm leading-none font-medium">
                        {allMembers.length === 0
                            // Whoever reads this is a member: none means not read yet
                            ? (loadFailed ? "Membres indisponibles" : "Chargement des membres…")
                            : presenceShown
                            ? `${onlineMemberCount} membre${onlineMemberCount >= 2 ? "s" : ""} connecté${onlineMemberCount >= 2 ? "s" : ""}`
                            : `${allMembers.length} membre${allMembers.length >= 2 ? "s" : ""}`}
                    </small>
                </div>
                <div className="flex flex-col overflow-y-auto">
                    {Object.entries(
                        (() => {
                            // Only those who may see this channel; online if connected to Solar. Outside a
                            // permanence in progress, all listed alike: no one is "Hors ligne"
                            const merged = allMembers.map(m => ({...m, isOnline: !presenceShown || onlineIds.has(m.id)}));

                            const online = merged.filter(m => m.isOnline);
                            const offline = merged.filter(m => !m.isOnline);

                            const grouped = online.reduce((acc, user) => {
                                const roleKey = memberGroup(user.role);
                                (acc[roleKey] ||= []).push(user);
                                return acc;
                            }, {} as Record<string, (UserFromList & { isOnline?: boolean })[]>);

                            if (offline.length > 0) {
                                grouped['offline'] = offline;
                            }

                            return grouped;
                        })()
                    ).sort(
                        ([roleA], [roleB]) => {
                            // Highest role first, then members without a role, then offline
                            if (roleA === 'offline') return 1;
                            if (roleB === 'offline') return -1;
                            const wA = roleWeight.get(roleA) ?? -Infinity;
                            const wB = roleWeight.get(roleB) ?? -Infinity;
                            return wA === wB ? 0 : wB > wA ? 1 : -1;
                        }
                    ).map(([role, users]) => {
                        const sortedUsers = [...users].sort((a, b) => a.username.localeCompare(b.username));
                        const GroupIcon = role === 'offline' ? undefined : groupIcon(role);

                        return (
                            <div key={role} className="mb-4">
                                <h4 className="flex items-center gap-1.5 text-md font-semibold text-foreground/80 mb-2 capitalize">
                                    {GroupIcon && <GroupIcon className="h-4 w-4 text-muted-foreground"/>}
                                    {role === 'offline' ? 'Hors ligne' : groupLabel(role)} — {users.length}
                                </h4>
                                <div className="flex flex-col gap-2">
                                    {sortedUsers.map(user => (
                                        <MemberProfileCard
                                            key={user.id}
                                            userId={user.id}
                                            name={user.username}
                                            image={user.image}
                                            className={cn(
                                                "flex items-center gap-2 p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700",
                                            )}
                                        >
                                            <div className="relative">
                                                <Avatar className={cn("h-8 w-8 rounded-lg border", !user.isOnline && "grayscale")}>
                                                    <AvatarImage src={user.image || ""} alt={user.username}/>
                                                    <AvatarFallback
                                                        className="rounded-lg bg-primary text-primary-foreground font-bold">
                                                        {user.username?.slice(0, 2).toUpperCase() || "US"}
                                                    </AvatarFallback>
                                                </Avatar>
                                                {presenceShown && user.isOnline && (() => {
                                                    const look = presenceLook(presenceOf(presences, user.id, presenceNow).status);
                                                    return (
                                                        <span title={look.label}
                                                              className={cn("absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-background", look.dot)}>
                                                            <span className="sr-only">{look.label}</span>
                                                        </span>
                                                    );
                                                })()}
                                            </div>
                                            <span className={cn("text-sm truncate", user.isOnline ? "text-foreground" : "text-muted-foreground")}
                                                  style={user.isOnline && colorOf(user.role) ? {color: colorOf(user.role)!} : undefined}>
                                                {user.username}
                                            </span>
                                        </MemberProfileCard>
                                    ))}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
            )}
        </div>
        </ChannelMentionContext.Provider>
        </MentionContext.Provider>
    );
}