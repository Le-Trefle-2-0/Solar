/**
 * Quick replies: messages a volunteer or manager inserts in an écoute in one tap (the wait before
 * someone answers, the emergency numbers…), then adjusts before sending. Set in the website's
 * settings, one per line; these until then.
 */

export const QUICK_REPLIES_KEY = 'quick_replies';

export const DEFAULT_QUICK_REPLIES = [
    'Bonjour et merci pour votre message. Un·e bénévole va vous répondre dans quelques minutes.',
    'Toute l’équipe est occupée pour le moment : un·e bénévole vous répondra dans environ 15 minutes. Merci de votre patience.',
    'Vous pouvez continuer à écrire ici en attendant : votre message sera lu.',
    'En cas de danger immédiat, appelez le 112. Le 3114 (prévention du suicide) répond jour et nuit, gratuitement.',
];

/** At most this many, each this long at most: a message has 2000 characters. */
export const MAX_QUICK_REPLIES = 20;
export const MAX_QUICK_REPLY_LENGTH = 2000;

/** The stored replies (a JSON array of strings), or the defaults when unset or unreadable. */
export function parseQuickReplies(value: string | null | undefined): string[] {
    if (!value) return DEFAULT_QUICK_REPLIES;
    try {
        const parsed = JSON.parse(value);
        if (!Array.isArray(parsed)) return DEFAULT_QUICK_REPLIES;
        return parsed
            .filter((r): r is string => typeof r === 'string')
            .map(r => r.trim())
            .filter(r => r.length > 0 && r.length <= MAX_QUICK_REPLY_LENGTH)
            .slice(0, MAX_QUICK_REPLIES);
    } catch {
        return DEFAULT_QUICK_REPLIES;
    }
}
