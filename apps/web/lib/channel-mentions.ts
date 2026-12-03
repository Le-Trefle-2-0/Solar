/**
 * Channel mentions in messages, as on Discord: "<#channelId>" in the stored text, shown as a link
 * "# Name" to the channel, or "🔒 Salon inaccessible" for a reader who may not open it. Only a
 * channel picked from the "#" suggestions becomes one, so a hashtag typed in a sentence stays text.
 * Safe to import in the browser; the access check is app/actions/channel-mentions.ts.
 */

export const CHANNEL_MENTION_RE = /<#([A-Za-z0-9_-]{1,128})>/g;
/** At most this many channels are resolved for one conversation's messages at a time. */
export const MAX_RESOLVE = 50;

/** A channel as the reader may see it: its name and where it opens, or locked. */
export type ChannelRef = {id: string; locked: false; name: string; href: string | null} | {id: string; locked: true};

/** The channels a text mentions, each once. */
export function channelMentionIds(content: string): string[] {
    return [...new Set([...content.matchAll(CHANNEL_MENTION_RE)].map(m => m[1]))];
}

/** The "#query" being typed just before the caret, if any (a "#" starting a word). */
export function channelQuery(textBeforeCaret: string): string | null {
    const m = textBeforeCaret.match(/(?:^|\s)#([^\s#<>]{0,30})$/);
    return m ? m[1] : null;
}

/**
 * What the member typed, with the "#Name" they picked from the suggestions turned into tokens.
 * Longest names first, so "#Chat bénévoles" wins over "#Chat".
 */
export function withChannelTokens(text: string, picked: Map<string, string>): string {
    let out = text;
    for (const [name, id] of [...picked].sort((a, b) => b[0].length - a[0].length)) {
        out = out.split(`#${name}`).join(`<#${id}>`);
    }
    return out;
}

/** The names everyone knows; any other channel is "#salon" outside the conversation itself. */
const KNOWN: Record<string, string> = {"1": "Discussion BE libre", benevoles: "Chat bénévoles"};

/** "<#id>" as "#Name" for previews and notifications: known names, or "#salon" (never an écoute's number). */
export function channelMentionsToText(content: string, names?: Map<string, string>): string {
    return content.replace(CHANNEL_MENTION_RE, (_, id: string) => `#${names?.get(id) ?? KNOWN[id] ?? "salon"}`);
}

/**
 * A link to one message: /app/m/<channelId>/<messageId>, which opens the channel's page on that
 * message (app/app/m/[channelId]/[messageId]/page.tsx). The channel is in the link itself, so it
 * keeps working when "Chat permanence" shows another permanence.
 */
export const messageLinkPath = (channelId: string, messageId: number) => `/app/m/${encodeURIComponent(channelId)}/${messageId}`;

/** A message link of this site, alone: its channel and message, or null. `host`: this site's. */
export function parseMessageLink(url: string, host: string): {channelId: string; messageId: number; path: string} | null {
    const m = url.match(/^https?:\/\/([^/\s?#]+)\/app\/m\/([A-Za-z0-9_-]{1,128})\/(\d{1,12})\/?$/);
    if (!m || m[1] !== host) return null;
    return {channelId: m[2], messageId: Number(m[3]), path: messageLinkPath(m[2], Number(m[3]))};
}

/** The channels of the message links of a text, to know what the reader may see of them. */
export function messageLinkChannelIds(content: string): string[] {
    return [...new Set([...content.matchAll(/\/app\/m\/([A-Za-z0-9_-]{1,128})\/\d{1,12}/g)].map(m => m[1]))];
}
