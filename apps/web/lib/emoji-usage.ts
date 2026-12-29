import {apiFetch} from "@/lib/api";

/**
 * The emoji each member uses most, first in the picker. Kept with their account
 * (/v1/me/preferences/emoji_usage), so the same on every computer: for each emoji a score and when it
 * was last used, never where nor in which message. A use counts for half a month later, so the list
 * follows the member's habits.
 */
export type EmojiUsage = Record<string, [score: number, lastUsed: number]>;

const HALF_LIFE_DAYS = 30;
const MAX_KEPT = 60;
/** Two rows of the picker */
export const FREQUENT_COUNT = 20;
/** Until a member has their own habits, the usual ones fill the list */
export const USUAL_EMOJI = ["👍", "❤️", "😂", "🙏", "👏", "🎉", "😊", "🥰", "😅", "😢", "🔥", "✅", "👀", "💪", "👋", "🤗", "😮", "🤔", "🙂", "💚"];

const today = (now: number) => Math.floor(now / 86_400_000);
const scoreNow = ([score, lastUsed]: [number, number], day: number) => score * 0.5 ** (Math.max(0, day - lastUsed) / HALF_LIFE_DAYS);

/** What is stored may be old or damaged: only well-formed entries are kept */
export function readUsage(value: unknown): EmojiUsage {
    const usage: EmojiUsage = Object.create(null);
    const entries = value && typeof value === "object" ? (value as {used?: unknown}).used : null;
    if (!Array.isArray(entries)) return usage;
    for (const e of entries.slice(0, MAX_KEPT)) {
        if (Array.isArray(e) && typeof e[0] === "string" && e[0].length <= 32 && Number.isFinite(e[1]) && Number.isFinite(e[2])) usage[e[0]] = [e[1], e[2]];
    }
    return usage;
}

function ranked(usage: EmojiUsage, day: number) {
    return Object.entries(usage).sort((a, b) => scoreNow(b[1], day) - scoreNow(a[1], day));
}

/** As stored: the most used first, the others forgotten */
export const writeUsage = (usage: EmojiUsage, now = Date.now()) =>
    ({used: ranked(usage, today(now)).slice(0, MAX_KEPT).map(([emoji, [score, day]]) => [emoji, Math.round(score * 1000) / 1000, day])});

export function addUses(usage: EmojiUsage, emoji: readonly string[], now = Date.now()): EmojiUsage {
    const day = today(now);
    const next: EmojiUsage = Object.assign(Object.create(null), usage);
    for (const e of emoji) next[e] = [(next[e] ? scoreNow(next[e], day) : 0) + 1, day];
    return next;
}

export function frequentEmoji(usage: EmojiUsage, now = Date.now()): string[] {
    return [...new Set([...ranked(usage, today(now)).map(([emoji]) => emoji), ...USUAL_EMOJI])].slice(0, FREQUENT_COUNT);
}

const PART = "\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?";
const EMOJI = new RegExp(`\\p{RI}\\p{RI}|${PART}(?:\\u200D${PART})*`, "gu");

/** The emoji of a text, each once: ten 😂 in a row are one use */
export const emojiIn = (text: string): string[] => [...new Set(text.match(EMOJI) ?? [])].filter(e => !/^[©®™]/.test(e));

// ---- The signed-in member's, shared by every picker of the page

const PATH = "/v1/me/preferences/emoji_usage";
const SAVE_AFTER_MS = 3000;
let current: EmojiUsage | null = null;
let list: string[] = USUAL_EMOJI;
let loading: Promise<void> | null = null;
let pending: string[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function show(usage: EmojiUsage) {
    current = usage;
    list = frequentEmoji(usage);
    listeners.forEach(l => l());
}

const read = async () => readUsage((await apiFetch(PATH) as {value?: unknown}).value);

function load() {
    loading ??= read().then(usage => show(addUses(usage, pending)), () => {
        // The API did not answer: the usual ones meanwhile, asked again at the next picker
        loading = null;
    });
}

async function save() {
    timer = null;
    const uses = pending;
    pending = [];
    try {
        // Read again first: another computer may have added its own since
        const usage = addUses(await read(), uses);
        await apiFetch(PATH, {method: "PUT", body: JSON.stringify({value: writeUsage(usage)})});
        show(addUses(usage, pending));
    } catch {
        // Not saved: these go with the next ones
        pending = [...uses, ...pending].slice(-200);
    }
}

export function recordEmoji(emoji: readonly string[]) {
    if (!emoji.length) return;
    pending.push(...emoji);
    if (current) show(addUses(current, emoji));
    timer ??= setTimeout(() => void save(), SAVE_AFTER_MS);
}

export function subscribeFrequentEmoji(listener: () => void) {
    listeners.add(listener);
    load();
    return () => void listeners.delete(listener);
}

export const frequentEmojiNow = () => list;
