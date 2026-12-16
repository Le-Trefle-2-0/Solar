import prisma from "@/lib/prisma";

/*
 * The Groq model Solar uses to write the short summary of a recruitment's offer (Configuration ›
 * Site public). The list comes from Groq's own API, so a model it retires or adds shows up there
 * without a new version of Solar. Server code only: it reads GROQ_API_KEY.
 */

export const GROQ_MODEL_KEY = "ai.groq_model";
export const DEFAULT_GROQ_MODEL = "qwen/qwen3.8-27b";
const GROQ_API = "https://api.groq.com/openai/v1";

export type GroqModel = {id: string; ownedBy: string; contextWindow: number};

/** Speech, text-to-speech and moderation models: they cannot write a summary. */
const NOT_FOR_TEXT = /whisper|orpheus|tts|guard|safeguard|distil-whisper/i;

/** The model chosen in the configuration, or the default. */
export async function groqModel(): Promise<string> {
    try {
        const row = await prisma.settings.findUnique({where: {key: GROQ_MODEL_KEY}});
        return row?.value || DEFAULT_GROQ_MODEL;
    } catch {
        return DEFAULT_GROQ_MODEL;
    }
}

let cache: {at: number; models: GroqModel[]} | null = null;

/**
 * The text models Groq offers this key now (active ones only), by name; kept 10 minutes.
 * `fresh` asks Groq again. Null without a key, or when Groq does not answer.
 */
export async function groqModels(fresh = false): Promise<GroqModel[] | null> {
    const key = process.env.GROQ_API_KEY;
    if (!key) return null;
    if (!fresh && cache && Date.now() - cache.at < 10 * 60_000) return cache.models;
    try {
        const response = await fetch(`${GROQ_API}/models`, {
            headers: {Authorization: `Bearer ${key}`},
            signal: AbortSignal.timeout(8000),
            cache: "no-store",
        });
        if (!response.ok) {
            console.error(`[groq] models unreadable (${response.status})`);
            return null;
        }
        const body = await response.json() as {data?: {id?: unknown; owned_by?: unknown; active?: unknown; context_window?: unknown}[]};
        const models = (body.data ?? [])
            .filter(m => typeof m.id === "string" && m.active !== false && !NOT_FOR_TEXT.test(m.id))
            .map(m => ({
                id: m.id as string,
                ownedBy: typeof m.owned_by === "string" ? m.owned_by : "",
                contextWindow: typeof m.context_window === "number" ? m.context_window : 0,
            }))
            .sort((a, b) => a.id.localeCompare(b.id));
        cache = {at: Date.now(), models};
        return models;
    } catch (e) {
        console.error("[groq] models unreadable:", e instanceof Error ? e.message : e);
        return null;
    }
}

export const GROQ_CHAT_URL = `${GROQ_API}/chat/completions`;
