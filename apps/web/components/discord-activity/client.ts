/**
 * How the Discord Activity talks to Solar. Inside Discord the page is served from
 * https://<application id>.discordsays.com, and every request goes through Discord's proxy:
 * URL mappings set in Discord's developer portal send /.proxy/api to Solar's API and /.proxy/ws
 * to its realtime service. Solar's session travels in a header (cookies would be third-party in
 * Discord's iframe).
 */

export type Availability = {
    open: boolean;
    closesAt?: string;
    nextOpening?: {start: string; end: string} | null;
    paused?: boolean;
    notice?: string | null;
};

export type TicketStatus = "waiting" | "started" | "closed" | "commented" | string;

export type ActivityTicket = {
    reference: string;
    status: TicketStatus;
    voice: boolean;
    activity: boolean;
    realtime: {channelId: string; uid: string; exp: number; sig: string};
};

export type ActivityState = {ticket: ActivityTicket | null; availability: Availability | null};

export type Reaction = {emoji: string; count: number; mine: boolean};
export type ActivityMessage = {
    id: number; mine: boolean; content: string; timestamp: number;
    /** Rewritten by the person after it was sent. */
    edited?: boolean;
    /** The message this one answers (an excerpt). */
    replyTo?: {id: number; mine: boolean; content: string} | null;
    reactions?: Reaction[];
};

/** The reactions offered on a message: few, and fit for an écoute. */
export const REACTIONS = ["❤️", "🙏", "👍", "🤗", "😢"] as const;

/** A reaction added or taken back, applied to the list at once (the server confirms it next). */
export function toggleReaction(list: ActivityMessage[], messageId: number, emoji: string, added: boolean): ActivityMessage[] {
    return list.map(m => {
        if (m.id !== messageId) return m;
        const reactions = [...(m.reactions ?? [])];
        const i = reactions.findIndex(r => r.emoji === emoji);
        if (added && (i < 0 || !reactions[i].mine)) {
            if (i < 0) reactions.push({emoji, count: 1, mine: true});
            else reactions[i] = {...reactions[i], count: reactions[i].count + 1, mine: true};
        } else if (!added && i >= 0 && reactions[i].mine) {
            if (reactions[i].count <= 1) reactions.splice(i, 1);
            else reactions[i] = {...reactions[i], count: reactions[i].count - 1, mine: false};
        }
        return {...m, reactions};
    });
}

export class ActivityError extends Error {
    constructor(readonly code: string, readonly status: number, readonly body: unknown = null) {
        super(code);
    }
}

/** The application id, read from the address Discord serves the Activity on. */
export function applicationIdFromHost(hostname: string): string | null {
    const match = /^(\d{15,22})\.discordsays\.com$/.exec(hostname);
    return match ? match[1] : null;
}

export const API_PREFIX = "/.proxy/api";
export const WS_PREFIX = "/.proxy/ws";

const REQUEST_TIMEOUT_MS = 15_000;
const READY_TIMEOUT_MS = 20_000;

export function createActivityApi(prefix = API_PREFIX) {
    /** Solar's session, set once Discord vouched for the person. */
    let session: string | null = null;

    async function call<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> {
        const token = session;
        const res = await fetch(`${prefix}${path}`, {
            method,
            // Never a screen that waits forever: Discord's relay or Solar not answering is an error to show
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            headers: {
                ...(token ? {"x-activity-session": token} : {}),
                ...(body !== undefined ? {"content-type": "application/json"} : {}),
            },
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new ActivityError((data as {error?: string} | null)?.error ?? "unavailable", res.status, data);
        return data as T;
    }

    return {
        setSession: (value: string) => {
            session = value;
        },
        token: (code: string) => call<{access_token: string; session: string}>("POST", "/v1/discord-activity/token", {code}),
        state: () => call<ActivityState>("GET", "/v1/discord-activity/state"),
        open: () => call<ActivityState & {waitingAhead?: number}>("POST", "/v1/discord-activity/open"),
        messages: () => call<{messages: ActivityMessage[]}>("GET", "/v1/discord-activity/messages"),
        send: (content: string, replyTo: number | null = null) =>
            call<{message: ActivityMessage}>("POST", "/v1/discord-activity/messages", {content, replyTo}),
        call: () => call<{url: string; expiresAt: number}>("POST", "/v1/discord-activity/call"),
        edit: (messageId: number, content: string) =>
            call<{success: true; content: string}>("PUT", `/v1/discord-activity/messages/${messageId}`, {content}),
        remove: (messageId: number) => call<{success: true}>("DELETE", `/v1/discord-activity/messages/${messageId}`),
        react: (messageId: number, emoji: string, added: boolean) =>
            call<{success: true}>("POST", "/v1/discord-activity/reactions", {messageId, emoji, added}),
        close: () => call<{success: true}>("POST", "/v1/discord-activity/close"),
    };
}

export type ActivityApi = ReturnType<typeof createActivityApi>;

/**
 * Signs in through Discord: the SDK asks Discord for a code (only the `identify` permission),
 * Solar exchanges it and answers with its session. Discord shows its consent screen the first time.
 */
/** Where the connection to Discord stopped: shown on the error screen, to tell what to look at. */
export class DiscordStepError extends Error {
    constructor(readonly step: "sdk" | "authorize" | "token" | "authenticate", readonly cause: unknown) {
        super(`${step}: ${describe(cause)}`);
    }
}

/** The person has not allowed Le Trèfle on their Discord account yet (or refused it). */
export class ConsentNeeded extends Error {}

/**
 * Discord authorizes an Activity once, even across a reload of its page: a new authorization is
 * then refused (« Already authenticated »). Without Solar's session kept from the first one, only
 * closing and opening the Activity again connects it.
 */
export class ReopenNeeded extends Error {}

/**
 * Solar's session, kept for this Activity's frame: a reload (Solar restarted, « Réessayer ») goes
 * on without asking Discord again, which would refuse. Never the Discord token, only Solar's
 * signed session (12 hours), and only in this frame's tab.
 */
const KEPT_SESSION = "trefle-activity-session";

function keptSession(): string | null {
    try {
        return sessionStorage.getItem(KEPT_SESSION);
    } catch {
        return null;
    }
}

export function keepSession(session: string | null) {
    try {
        if (session) sessionStorage.setItem(KEPT_SESSION, session);
        else sessionStorage.removeItem(KEPT_SESSION);
    } catch {
        // No storage in this frame: a lost session then needs the Activity opened again
    }
}

/**
 * Launched on a server: Discord shows its members who opened the Activity. The écoute only opens
 * in the bot's private messages (the bot registers the launch there only; this is the last guard).
 */
export class OpenedOnServer extends Error {}

const describe = (e: unknown) => (e as {message?: string})?.message ?? String(e);

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${what}: no answer after ${ms / 1000} s`)), ms);
        promise.then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); });
    });
}

type Sdk = import("@discord/embedded-app-sdk").DiscordSDK;

/**
 * One SDK per page: Discord answers its handshake once, a second instance waits forever (a retry
 * used to stay on « Connexion sécurisée… »).
 */
let sdkReady: Promise<Sdk> | null = null;

function discordSdk(applicationId: string): Promise<Sdk> {
    sdkReady ??= (async () => {
        const {DiscordSDK} = await import("@discord/embedded-app-sdk");
        const sdk = new DiscordSDK(applicationId);
        await withTimeout(sdk.ready(), READY_TIMEOUT_MS, "Discord");
        return sdk;
    })().catch(e => {
        sdkReady = null;
        throw new DiscordStepError("sdk", e);
    });
    return sdkReady;
}

/**
 * Discord vouches for the person, then Solar gives the page its session.
 * - `interactive: false`: only if Le Trèfle is already allowed on their account; otherwise
 *   ConsentNeeded, and the page asks them first (nothing pops up unannounced).
 * - `interactive: true`: Discord's consent window, after they pressed « Se connecter ».
 */
type Connection = {sdk: Sdk; session: string};

/**
 * The connection under way, shared: Discord takes one authorization at a time (a second one is
 * refused, « Already authing », and the first one then never ends). React starts the page twice in
 * development, and a press on « Se connecter » may come while Discord's window is already open.
 */
let connecting: Promise<Connection> | null = null;

/** The connection made, kept: a retry (Solar restarted, the network back) reuses it. */
let connected: Connection | null = null;

export function connectToDiscord(applicationId: string, api: ActivityApi, options: {interactive: boolean}): Promise<Connection> {
    if (connected) return Promise.resolve(connected);
    connecting ??= connect(applicationId, api, options).then(c => {
        keepSession(c.session);
        return (connected = c);
    }).finally(() => {
        connecting = null;
    });
    return connecting;
}

async function connect(applicationId: string, api: ActivityApi, {interactive}: {interactive: boolean}): Promise<Connection> {
    const sdk = await discordSdk(applicationId);
    // Before anything is asked or opened
    if (sdk.guildId) throw new OpenedOnServer("guild");
    // Already connected in this frame before a reload: Discord would refuse a second authorization
    const kept = keptSession();
    if (kept) return {sdk, session: kept};
    let code: string;
    try {
        ({code} = await sdk.commands.authorize({
            client_id: applicationId,
            response_type: "code",
            state: "",
            ...(interactive ? {} : {prompt: "none" as const}),
            scope: ["identify"],
        }));
    } catch (e) {
        if (/already authenticated/i.test(describe(e))) throw new ReopenNeeded(`authorize: ${describe(e)}`);
        // Not allowed yet (silent attempt), or the person closed the consent window
        const code = (e as {code?: number})?.code;
        throw new ConsentNeeded(`authorize${code !== undefined ? ` ${code}` : ""}: ${describe(e)}`);
    }
    let token: {access_token: string; session: string};
    try {
        token = await api.token(code);
    } catch (e) {
        if (e instanceof ActivityError && e.code === "not_configured") throw e;
        throw new DiscordStepError("token", e);
    }
    try {
        await withTimeout(sdk.commands.authenticate({access_token: token.access_token}), REQUEST_TIMEOUT_MS, "Discord");
    } catch (e) {
        throw new DiscordStepError("authenticate", e);
    }
    return {sdk, session: token.session};
}

/**
 * A page outside Discord (the call: Discord gives its Activities no microphone), through Discord's
 * own « open a link », which asks the person first. Outside Discord (the preview), a new tab.
 */
export async function openOutside(url: string): Promise<boolean> {
    if (!connected) {
        window.open(url, "_blank", "noopener");
        return true;
    }
    try {
        const {opened} = await connected.sdk.commands.openExternalLink({url});
        return opened !== false;
    } catch {
        return false;
    }
}

/** "jeudi 11 décembre à 20:00" */
export function formatOpening(iso: string): string {
    const date = new Date(iso);
    const day = date.toLocaleDateString("fr-FR", {weekday: "long", day: "numeric", month: "long"});
    const time = date.toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit"});
    return `${day} à ${time}`;
}

export const formatTime = (timestamp: number) =>
    new Date(timestamp).toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit"});
