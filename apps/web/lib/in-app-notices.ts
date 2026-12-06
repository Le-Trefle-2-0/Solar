/**
 * The notices shown inside Solar (components/in-app-notifications.tsx): only what is addressed to
 * the member, a mention of them or a direct message, never the rest of the channels' traffic, and
 * never for the conversation already open. Desktop notifications and sounds are
 * components/desktop/desktop-notifications.tsx.
 */

export type InAppNoticeKind = "mention" | "direct";

/** What the realtime service sends with "mention" and "directMessage" */
export interface AddressedEvent {
    channelId?: string;
    messageId?: number;
    from?: { id?: string; name?: string; image?: string | null } | null;
    /** The message's start, mentions as "@Name" */
    preview?: string;
}

export interface InAppNotice {
    /** One card per conversation and kind: a new message there updates it */
    id: string;
    kind: InAppNoticeKind;
    channelId: string;
    authorName: string;
    authorImage: string | null;
    preview: string;
    path: string;
    /** Messages it stands for */
    count: number;
    at: number;
}

/** The page of a channel: the shared ones, a direct conversation, otherwise the permanence chat */
export function channelPath(channelId: string): string {
    if (channelId === "1") return "/app/be";
    if (channelId === "benevoles") return "/app/benevoles";
    if (channelId.startsWith("dm-")) return `/app/messages/${encodeURIComponent(channelId)}`;
    return "/app/chat";
}

export function channelLabel(kind: InAppNoticeKind, channelId: string): string {
    if (kind === "direct" || channelId.startsWith("dm-")) return "Message privé";
    if (channelId === "1") return "Discussion BE libre";
    if (channelId === "benevoles") return "Chat bénévoles";
    return "Chat Permanence";
}

function samePath(a: string, b: string): boolean {
    const clean = (p: string) => {
        try {
            return decodeURIComponent(p).replace(/\/+$/, "");
        } catch {
            return p.replace(/\/+$/, "");
        }
    };
    return clean(a) === clean(b);
}

/**
 * The card for an event, or null: none without a channel, for a mention in a direct conversation
 * (its message is announced as such), in Ne pas déranger, or when that conversation is the page in
 * front of the member.
 */
export function inAppNotice(kind: InAppNoticeKind, event: AddressedEvent | null | undefined, context: {
    pathname: string | null;
    /** The page is shown (not a background tab) */
    visible: boolean;
    doNotDisturb: boolean;
    now: number;
}): InAppNotice | null {
    const channelId = event?.channelId;
    if (!channelId || context.doNotDisturb) return null;
    if (kind === "mention" && channelId.startsWith("dm-")) return null;
    const path = channelPath(channelId);
    if (context.visible && context.pathname && samePath(context.pathname, path)) return null;
    return {
        id: `${kind}:${channelId}`,
        kind,
        channelId,
        authorName: event?.from?.name?.trim() || "Un membre",
        authorImage: event?.from?.image || null,
        preview: typeof event?.preview === "string" ? event.preview : "",
        path,
        count: 1,
        at: context.now,
    };
}

/** Cards shown at once: the oldest goes */
export const MAX_NOTICES = 3;

/** A new card on top, or the conversation's card brought up to date with this message */
export function addNotice(list: InAppNotice[], notice: InAppNotice): InAppNotice[] {
    const previous = list.find(n => n.id === notice.id);
    const merged = previous ? {...notice, count: previous.count + 1} : notice;
    return [merged, ...list.filter(n => n.id !== notice.id)].slice(0, MAX_NOTICES);
}

/** The cards of a conversation the member has just opened go */
export function dropOpened(list: InAppNotice[], pathname: string | null): InAppNotice[] {
    if (!pathname) return list;
    const next = list.filter(n => !samePath(n.path, pathname));
    return next.length === list.length ? list : next;
}
