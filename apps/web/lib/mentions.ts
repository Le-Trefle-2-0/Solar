/**
 * Mentions in messages: "<@userId>" in the stored text, shown as "@Name". Same format as
 * apps/api/src/lib/mentions.ts. Safe to import in the browser.
 */
export const MENTION_RE = /<@([A-Za-z0-9_-]{1,128})>/g;
/** At most this many members are counted as mentioned in one message. */
export const MAX_MENTIONS = 20;

/** The members a text mentions, each once. */
export function mentionedIds(content: string): string[] {
    return [...new Set([...content.matchAll(MENTION_RE)].map(m => m[1]))];
}

/** "<@id>" as "@Name", for previews and notifications. */
export function mentionsToText(content: string, names: Map<string, string>): string {
    return content.replace(MENTION_RE, (_, id: string) => `@${names.get(id) ?? "membre"}`);
}

/**
 * What the member typed, with the "@Name" they picked from the suggestions turned into tokens.
 * Longest names first, so "@Marie Claire" wins over "@Marie".
 */
export function withMentionTokens(text: string, picked: Map<string, string>): string {
    let out = text;
    for (const [name, id] of [...picked].sort((a, b) => b[0].length - a[0].length)) {
        out = out.split(`@${name}`).join(`<@${id}>`);
    }
    return out;
}

/** The "@query" being typed just before the caret, if any. */
export function mentionQuery(textBeforeCaret: string): string | null {
    const m = textBeforeCaret.match(/(?:^|\s)@([^\s@<>]{0,30})$/);
    return m ? m[1] : null;
}
