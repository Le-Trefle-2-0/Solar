/**
 * Emoji shortcodes in the chat, as on Discord: ":wink:" becomes 😉 once its closing colon is typed,
 * and ":wi" suggests the emoji whose name starts so. The names are Slack's and Discord's
 * (lib/emoji-shortcodes.json, from emojibase: scripts/generate-emoji-shortcodes.mjs).
 *
 * A shortcode starts the text or follows a space, so times ("10:30:45"), addresses ("https://…")
 * and smileys (":)") are never touched.
 */

export type Shortcodes = Readonly<Record<string, string>>;

const NAME = "[a-z0-9_+\\-]";
/** ":name:" just typed, at the end of the text before the caret */
const CLOSED = new RegExp(`(^|\\s):(${NAME}{1,40}):$`, "i");
/** ":na" being typed, at least two characters */
const OPEN = new RegExp(`(?:^|\\s):(${NAME}{2,40})$`, "i");
/** Every ":name:" of a text */
const ALL = new RegExp(`(^|\\s):(${NAME}{1,40}):(?=$|\\s|[.,!?;)])`, "gi");

let loading: Promise<Shortcodes> | null = null;

/** The dictionary, loaded once, when a chat first needs it (60 KB, not in the page's first load). */
export function loadShortcodes(): Promise<Shortcodes> {
    loading ??= import("./emoji-shortcodes.json").then(m => (m.default ?? m) as Shortcodes);
    return loading;
}

/**
 * The text before the caret with a just-closed ":name:" replaced by its emoji, or null when there
 * is none (or the name is unknown).
 */
export function completeShortcode(beforeCaret: string, codes: Shortcodes): string | null {
    const m = beforeCaret.match(CLOSED);
    if (!m) return null;
    const emoji = codes[m[2].toLowerCase()];
    if (!emoji) return null;
    return beforeCaret.slice(0, beforeCaret.length - m[0].length) + m[1] + emoji;
}

/** The ":query" being typed before the caret, if any. */
export function shortcodeQuery(beforeCaret: string): string | null {
    const m = beforeCaret.match(OPEN);
    return m ? m[1].toLowerCase() : null;
}

/** Every known ":name:" of a text as its emoji (what is left when sending, a paste…). */
export function replaceShortcodes(text: string, codes: Shortcodes): string {
    return text.replace(ALL, (whole, before: string, name: string) => {
        const emoji = codes[name.toLowerCase()];
        return emoji ? before + emoji : whole;
    });
}

/**
 * Text smileys and their emoji. Only unambiguous ones: "8)" or "B)" (a list, a grade) are left out.
 * Longest first, so ">:(" wins over ":(" and ":-)" over ":)".
 */
const EMOTICONS: readonly (readonly [string, string])[] = [
    [">:(", "😠"], [":'(", "😢"], ["</3", "💔"],
    [":-)", "🙂"], [":)", "🙂"], ["(:", "🙂"],
    [";-)", "😉"], [";)", "😉"],
    [":-(", "🙁"], [":(", "🙁"],
    [":-D", "😃"], [":D", "😃"], ["xD", "😆"], ["XD", "😆"],
    [":-P", "😛"], [":P", "😛"], [":p", "😛"], [";P", "😜"], [";p", "😜"],
    [":-O", "😮"], [":O", "😮"], [":o", "😮"],
    [":-/", "😕"], [":/", "😕"], [":|", "😐"], [":-*", "😘"], [":*", "😘"],
    ["<3", "❤️"], ["^^", "😊"],
];
const EMOTICON_OF = new Map(EMOTICONS);
const EMOTICON_RE = EMOTICONS.map(([text]) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("|");
/** A smiley followed by the space just typed */
const EMOTICON_TYPED = new RegExp(`(^|\\s)(${EMOTICON_RE})(\\s)$`);
/** Every smiley standing on its own (start or space before, end, space or punctuation after) */
const EMOTICON_ALL = new RegExp(`(^|\\s)(${EMOTICON_RE})(?=$|\\s|[.,!?])`, "g");

/**
 * The text before the caret with a smiley turned into its emoji once the space after it is typed,
 * or null. A smiley inside a word or an address ("http://", "C:/") is never one.
 */
export function completeEmoticon(beforeCaret: string): string | null {
    const m = beforeCaret.match(EMOTICON_TYPED);
    if (!m) return null;
    return beforeCaret.slice(0, beforeCaret.length - m[0].length) + m[1] + EMOTICON_OF.get(m[2]) + m[3];
}

/** Every smiley standing on its own as its emoji (when sending: the last one has no space after). */
export function replaceEmoticons(text: string): string {
    return text.replace(EMOTICON_ALL, (_, before: string, smiley: string) => before + (EMOTICON_OF.get(smiley) ?? smiley));
}

/** Suggestions for ":query": names starting with it first (shortest first), then containing it. */
export function searchShortcodes(query: string, codes: Shortcodes, limit = 8): {name: string; emoji: string}[] {
    const q = query.toLowerCase();
    const starts: string[] = [];
    const contains: string[] = [];
    for (const name of Object.keys(codes)) {
        if (name.startsWith(q)) starts.push(name);
        else if (name.includes(q)) contains.push(name);
    }
    starts.sort((a, b) => a.length - b.length || a.localeCompare(b));
    contains.sort((a, b) => a.length - b.length || a.localeCompare(b));
    // One line per emoji: aliases of an emoji already listed are left out
    const seen = new Set<string>();
    const out: {name: string; emoji: string}[] = [];
    for (const name of [...starts, ...contains]) {
        const emoji = codes[name];
        if (seen.has(emoji)) continue;
        seen.add(emoji);
        out.push({name, emoji});
        if (out.length >= limit) break;
    }
    return out;
}
