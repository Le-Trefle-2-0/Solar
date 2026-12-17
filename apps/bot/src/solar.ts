import type {DiscordFile} from './media.js';
/**
 * Client of the Solar API routes made for the bot (apps/api/src/routes/v1/botBridge.ts).
 * Authenticated with the bot account's API key (`token` header, never in the URL).
 */

/**
 * `paused`: the running permanence takes no new écoute for now; `closedEarly`: it was closed before
 * its planned end; `cutOff`: it is in its last minutes, when new écoutes stop (`end`: its end).
 * `notice`: then, the information message set in Solar for the opening channel.
 */
export type PermanenceStatus =
    | {open: true; closesAt: string}
    | {open: false; nextOpening: {start: string; end: string} | null; paused?: boolean; closedEarly?: boolean;
        cutOff?: {at: string; end: string}; notice?: string | null};

export type TicketRef = {ticketId: number; channelId: string; reference: string};
/** `activity`: followed in the Discord Activity, where the person reads the messages themselves. */
export type ActiveTicket = TicketRef & {discordUserId: string; activity?: boolean};
/** `replyToDiscordId`: the Discord message the volunteer answered, if any. */
export type PendingMessage = {id: number; content: string; timestamp: number; replyToDiscordId?: string | null};
/** Volunteers' reactions on a message, and the Discord message it is. */
export type ReactionState = {channelId: string; discordMessageId: string | null; emojis: string[]};

export type OpenResult =
    | {kind: 'opened'; ticket: TicketRef; waitingAhead: number}
    | {kind: 'already_open'; ticket: TicketRef}
    | {kind: 'permanence_closed'; nextOpening: {start: string; end: string} | null; paused?: boolean};

/** `partly`: saved, but some of its files were refused (not images, too large…); `refused`: nothing could be passed on */
export type PostResult = 'saved' | 'partly' | 'refused' | 'duplicate' | 'ticket_closed';

export interface SolarApi {
    permanence(): Promise<PermanenceStatus>;
    /** Channels and message set in Solar's settings page (null fields: use the .env). */
    discordSettings(): Promise<{channels: Record<string, string | null>; publishOpeningMessage: boolean}>;
    /** The opening message the bot just posted (when asked to publish a new one). */
    reportOpeningMessage(messageId: string): Promise<void>;
    activeTickets(): Promise<ActiveTicket[]>;
    openTicket(discordUserId: string): Promise<OpenResult>;
    postUserMessage(channelId: string, discordMessageId: string, content: string, replyToDiscordId?: string | null, files?: DiscordFile[]): Promise<PostResult>;
    pending(channelId: string): Promise<PendingMessage[] | null>;
    /** `discordMessageId`: what the message became on Discord (for replies and reactions). */
    markRelayed(messageId: number, discordMessageId?: string): Promise<void>;
    /** The user reacted, or took a reaction back, on Discord. */
    userReaction(channelId: string, discordMessageId: string, emoji: string, added: boolean): Promise<void>;
    /** Null when the message is not in an open Discord écoute. */
    reactionState(messageId: number): Promise<ReactionState | null>;
    markUndelivered(messageId: number): Promise<void>;
    /** The user edited or deleted one of their private messages (#76): Solar follows. */
    userMessageChanged(channelId: string, discordMessageId: string, change: {content: string} | 'deleted'): Promise<void>;
    /** `withdraw`: the écoute could not start; Solar deletes it if nobody wrote in it. */
    close(channelId: string, withdraw?: boolean): Promise<boolean>;
    /** The Discord channel bridged with Solar's volunteers' chat, or null when the bridge is off. */
    volunteersChannel(): Promise<string | null>;
    /** A message written in that channel, for Solar's volunteers' chat. */
    postVolunteersMessage(message: VolunteersMessage): Promise<void>;
    /** A message of the bridged channel edited or deleted on Discord (#76). */
    volunteersMessageChanged(discordMessageId: string, change: {content: string} | 'deleted'): Promise<void>;
    /** Connected to Discord or not (#305): Solar e-mails its admins when it lasts, or when these stop */
    reportHealth(discord: 'ready' | 'reconnecting', ping: number | null): Promise<void>;
}

export type VolunteersMessage = {
    discordMessageId: string;
    discordUserId: string;
    name: string;
    avatarUrl: string | null;
    content: string;
    replyToDiscordId: string | null;
    /** Its pictures and stickers: Solar copies the images */
    attachments?: DiscordFile[];
};

export class SolarApiError extends Error {
    constructor(readonly status: number, readonly path: string) {
        super(`Solar API ${path} answered ${status}`);
    }
}

export function createSolarApi(baseUrl: string, apiKey: string, fetchImpl: typeof fetch = fetch): SolarApi {
    const base = baseUrl.replace(/\/$/, '');

    async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{status: number; data: any}> {
        const res = await fetchImpl(`${base}${path}`, {
            method,
            headers: {token: apiKey, ...(body !== undefined ? {'content-type': 'application/json'} : {})},
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(10_000),
        });
        const text = await res.text();
        let data: any = null;
        try {
            data = text ? JSON.parse(text) : null;
        } catch {
            data = null;
        }
        return {status: res.status, data};
    }

    const ok = (r: {status: number}, path: string, accepted: number[] = [200, 201]) => {
        if (!accepted.includes(r.status)) throw new SolarApiError(r.status, path);
    };

    return {
        async permanence() {
            const r = await call('GET', '/v1/bot/permanence');
            ok(r, 'permanence');
            return r.data as PermanenceStatus;
        },
        async discordSettings() {
            const r = await call('GET', '/v1/bot/settings');
            ok(r, 'settings');
            return {channels: (r.data?.discord ?? {}) as Record<string, string | null>, publishOpeningMessage: r.data?.publishOpeningMessage === true};
        },
        async reportOpeningMessage(messageId) {
            ok(await call('POST', '/v1/bot/settings/opening-message', {messageId}), 'opening-message');
        },
        async activeTickets() {
            const r = await call('GET', '/v1/bot/tickets/active');
            ok(r, 'tickets/active');
            return (r.data?.tickets ?? []) as ActiveTicket[];
        },
        async openTicket(discordUserId) {
            const r = await call('POST', '/v1/bot/tickets', {discordUserId});
            if (r.status === 201) return {kind: 'opened', ticket: r.data.ticket, waitingAhead: r.data.waitingAhead ?? 0};
            if (r.status === 409) return {kind: 'already_open', ticket: r.data.ticket};
            if (r.status === 403 && r.data?.error === 'permanence_closed') {
                return {kind: 'permanence_closed', nextOpening: r.data.nextOpening ?? null, ...(r.data.paused ? {paused: true} : {})};
            }
            throw new SolarApiError(r.status, 'tickets');
        },
        async postUserMessage(channelId, discordMessageId, content, replyToDiscordId, files = []) {
            const r = await call('POST', `/v1/bot/tickets/${encodeURIComponent(channelId)}/messages`, {
                discordMessageId, content, ...(replyToDiscordId ? {replyToDiscordId} : {}), ...(files.length ? {attachments: files} : {}),
            });
            if (r.status === 404) return 'ticket_closed';
            // Only files, none of them an image Solar takes
            if (r.status === 422) return 'refused';
            ok(r, 'messages');
            if (r.data?.duplicate) return 'duplicate';
            return r.data?.refused?.length ? 'partly' : 'saved';
        },
        async pending(channelId) {
            const r = await call('GET', `/v1/bot/tickets/${encodeURIComponent(channelId)}/pending`);
            if (r.status === 404) return null;
            ok(r, 'pending');
            return (r.data?.messages ?? []) as PendingMessage[];
        },
        async markRelayed(messageId, discordMessageId) {
            ok(await call('POST', `/v1/bot/messages/${messageId}/relayed`, discordMessageId ? {discordMessageId} : {}), 'relayed', [200, 404]);
        },
        async userReaction(channelId, discordMessageId, emoji, added) {
            // 404: the écoute is closed or the message unknown to Solar; 400: an emoji Solar cannot show
            ok(await call('POST', `/v1/bot/tickets/${encodeURIComponent(channelId)}/reactions`, {discordMessageId, emoji, added}), 'reactions', [200, 400, 404]);
        },
        async reactionState(messageId) {
            const r = await call('GET', `/v1/bot/messages/${messageId}/reactions`);
            if (r.status === 404) return null;
            ok(r, 'reactions');
            return r.data as ReactionState;
        },
        async markUndelivered(messageId) {
            ok(await call('POST', `/v1/bot/messages/${messageId}/undelivered`), 'undelivered', [200, 404]);
        },
        async userMessageChanged(channelId, discordMessageId, change) {
            const path = `/v1/bot/tickets/${encodeURIComponent(channelId)}/messages/${discordMessageId}/${change === 'deleted' ? 'delete' : 'edit'}`;
            // 404: the écoute is closed or Solar never had that message; 400: emptied (images only)
            ok(await call('POST', path, change === 'deleted' ? {} : change), 'message change', [200, 400, 404]);
        },
        async volunteersChannel() {
            const r = await call('GET', '/v1/bot/volunteers-bridge');
            ok(r, 'volunteers-bridge');
            return typeof r.data?.channelId === 'string' ? r.data.channelId : null;
        },
        async reportHealth(discord, ping) {
            ok(await call('POST', '/v1/bot/health', {discord, ping: ping !== null && Number.isFinite(ping) ? Math.round(ping) : null}), 'health');
        },
        async volunteersMessageChanged(discordMessageId, change) {
            const path = `/v1/bot/volunteers/messages/${discordMessageId}/${change === 'deleted' ? 'delete' : 'edit'}`;
            // 404: never reached Solar; 409: the bridge was turned off; 400: emptied
            ok(await call('POST', path, change === 'deleted' ? {} : change), 'volunteers message change', [200, 400, 404, 409]);
        },
        async postVolunteersMessage(message) {
            // 409: the bridge was turned off meanwhile
            ok(await call('POST', '/v1/bot/volunteers/messages', message), 'volunteers/messages', [200, 409]);
        },
        async close(channelId, withdraw = false) {
            const r = await call('POST', `/v1/bot/tickets/${encodeURIComponent(channelId)}/close`, withdraw ? {withdraw: true} : {});
            if (r.status === 404) return false;
            ok(r, 'close');
            return true;
        },
    };
}
