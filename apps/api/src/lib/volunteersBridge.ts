import {z} from 'zod';
import {prisma} from '../prisma.js';
import {attachmentContent} from './attachments.js';
import {VOLUNTEERS_CHANNEL_ID} from './channelAccess.js';
import {getDiscordCredentials} from './discordBotCredentials.js';
import {memberAvatarUrl} from './memberAvatar.js';

/**
 * The volunteers' chat ("Bénévoles") bridged with a channel of the association's Discord, so a
 * volunteer on Discord and another on Solar talk in real time:
 * - Discord → Solar: the bot reads the channel and posts each message here (POST
 *   /v1/bot/volunteers/messages). Written by someone whose Discord account is linked to Solar, it
 *   is that member's message; otherwise it keeps their Discord name and avatar (externalAuthor).
 * - Solar → Discord: each message written in Solar goes to the channel through a webhook the bot
 *   creates there, under the member's pseudo (their first name when they have not chosen one) and
 *   with their photo: the Discord one when their profile follows it, their Solar one otherwise.
 *
 * The channel is one of the server the bot is set up on (the same as the écoutes').
 *
 * Only that name and photo go to Discord: never a full name nor anything of the membership.
 */

export const VOLUNTEERS_BRIDGE_KEY = 'volunteers_discord_bridge';

const DISCORD_ID = /^\d{15,22}$/;
export const WEBHOOK_URL = /^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d{15,22}\/[A-Za-z0-9_-]{20,100}$/;

export type VolunteersBridge = {enabled: boolean; channelId: string | null; webhookUrl: string | null};

/** What the settings page sends: the channel, picked among the bot's server's; the webhook is the bot's. */
export const bridgeSchema = z.object({
    enabled: z.boolean(),
    channelId: z.union([z.string().trim().regex(DISCORD_ID), z.literal(''), z.null()]).transform(v => v || null),
}).strict();

export function parseBridge(value: string | null | undefined): VolunteersBridge {
    const empty = {enabled: false, channelId: null, webhookUrl: null};
    if (!value) return empty;
    try {
        const raw = JSON.parse(value) as Record<string, unknown>;
        return {
            enabled: raw.enabled === true,
            channelId: typeof raw.channelId === 'string' && DISCORD_ID.test(raw.channelId) ? raw.channelId : null,
            webhookUrl: typeof raw.webhookUrl === 'string' && WEBHOOK_URL.test(raw.webhookUrl) ? raw.webhookUrl : null,
        };
    } catch {
        return empty;
    }
}

export async function readBridge(): Promise<VolunteersBridge> {
    return parseBridge((await prisma.settings.findUnique({where: {key: VOLUNTEERS_BRIDGE_KEY}}))?.value);
}

export async function writeBridge(bridge: VolunteersBridge) {
    const value = JSON.stringify(bridge);
    await prisma.settings.upsert({where: {key: VOLUNTEERS_BRIDGE_KEY}, update: {value}, create: {key: VOLUNTEERS_BRIDGE_KEY, value}});
}

/** Working only with both ends set. */
export const bridgeActive = (b: VolunteersBridge) => b.enabled && !!b.channelId && !!b.webhookUrl;

/** Solar's channels everyone knows by name; any other one (an écoute, a permanence) stays unnamed on Discord. */
const SHARED_CHANNELS: Record<string, string> = {'1': 'Discussion BE libre', benevoles: 'Chat bénévoles'};

/**
 * The name a member has on Discord: their pseudo, or their first name when they have not chosen
 * one (Solar then shows their full name, which stays inside Solar).
 */
export function bridgeName(u: {displayUsername: string | null; firstName: string | null; name: string}): string | null {
    const firstName = u.firstName?.trim() || u.name.trim().split(/\s+/)[0];
    // An account named after its e-mail address: never sent
    return u.displayUsername?.trim() || (firstName && !firstName.includes('@') ? firstName : null);
}

/**
 * "<@solarId>" mentions: the member's Discord mention when linked, "@pseudo" otherwise. "<#solarId>"
 * channel mentions: "#Discussion BE libre" or "#Chat bénévoles", and "#salon Solar" for any other
 * (an écoute's number never reaches Discord).
 */
export function toDiscordText(content: string, discordIdOf: Map<string, string>, nameOf: Map<string, string>): string {
    return content
        .replace(/<@([A-Za-z0-9_-]{1,128})>/g, (_, id: string) => {
            const discordId = discordIdOf.get(id);
            return discordId ? `<@${discordId}>` : `@${nameOf.get(id) ?? 'membre'}`;
        })
        .replace(/<#([A-Za-z0-9_-]{1,128})>/g, (_, id: string) => `#${SHARED_CHANNELS[id] ?? 'salon Solar'}`);
}

/** A Solar message as Discord text: members mentioned by their Discord mention when linked, by their name there otherwise. */
async function discordText(content: string): Promise<{text: string; users: string[]}> {
    const ids = [...new Set([...content.matchAll(/<@([A-Za-z0-9_-]{1,128})>/g)].map(m => m[1]))];
    const mentioned = ids.length ? await prisma.user.findMany({
        where: {id: {in: ids}},
        select: {id: true, name: true, firstName: true, displayUsername: true, accounts: {where: {providerId: 'discord'}, select: {accountId: true}}},
    }) : [];
    const discordIdOf = new Map(mentioned.flatMap(u => (u.accounts[0] ? [[u.id, u.accounts[0].accountId] as [string, string]] : [])));
    const nameOf = new Map(mentioned.map(u => [u.id, bridgeName(u) ?? 'membre']));
    return {text: toDiscordText(content, discordIdOf, nameOf).slice(0, 2000), users: [...discordIdOf.values()]};
}

/**
 * A message of the volunteers' chat edited or deleted in Solar (#76): its copy on Discord follows,
 * through the webhook that posted it. A message that came from Discord is not the webhook's:
 * Discord refuses, and it stays as its author wrote it there.
 */
export async function relayChangeToDiscord(
    message: {channelId: string; discordID: string | null},
    change: {content: string} | 'deleted',
    fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
    if (message.channelId !== VOLUNTEERS_CHANNEL_ID || !message.discordID) return false;
    const bridge = await readBridge();
    if (!bridgeActive(bridge)) return false;
    const url = `${bridge.webhookUrl}/messages/${message.discordID}`;
    const body = change === 'deleted' ? null : await discordText(change.content);
    const res = await fetchImpl(url, {
        method: change === 'deleted' ? 'DELETE' : 'PATCH',
        ...(body ? {headers: {'content-type': 'application/json'}, body: JSON.stringify({content: body.text, allowed_mentions: {parse: [], users: body.users}})} : {}),
        signal: AbortSignal.timeout(10_000),
    });
    // 403/404: not the webhook's message (written on Discord), or already deleted there
    if (!res.ok && ![403, 404].includes(res.status)) console.warn(`[bridge] Discord webhook answered ${res.status}`);
    return res.ok;
}

/** Sends a Solar message to the Discord channel; returns the Discord message's id. */
export async function relayToDiscord(
    message: {id: number; channelId: string; userId: string; content: string; attachments?: {id: string}[]},
    fetchImpl: typeof fetch = fetch,
    readAttachment: (id: string) => Promise<{name: string; mime: string; content: Buffer} | null> = attachmentContent,
): Promise<string | null> {
    if (message.channelId !== VOLUNTEERS_CHANNEL_ID) return null;
    const bridge = await readBridge();
    if (!bridgeActive(bridge)) return null;

    const author = await prisma.user.findUnique({
        where: {id: message.userId},
        select: {name: true, firstName: true, displayUsername: true, image: true, discordSync: true, discordSyncImage: true, discordAvatarHash: true, accounts: {where: {providerId: 'discord'}, select: {accountId: true}}},
    });
    if (!author) return null;
    const authorDiscordId = author.accounts[0]?.accountId;

    const {text, users} = await discordText(message.content);

    // The Discord avatar, when the photo follows Discord (the server's one when it came from the
    // association's server); otherwise the Solar photo, at a signed address
    const [kind, hash] = (author.discordAvatarHash ?? '').split(':');
    const follows = author.discordSync && author.discordSyncImage && authorDiscordId && hash;
    const guildId = follows && kind === 'guild' ? (await getDiscordCredentials().catch(() => null))?.guildId : null;
    const avatarUrl = follows && kind === 'user' ? `https://cdn.discordapp.com/avatars/${authorDiscordId}/${hash}.webp?size=128`
        : follows && guildId ? `https://cdn.discordapp.com/guilds/${guildId}/users/${authorDiscordId}/avatars/${hash}.webp?size=128`
            : memberAvatarUrl(message.userId, author.image);

    const payload = {
        content: text,
        username: (bridgeName(author) ?? 'Membre de Solar').slice(0, 80),
        ...(avatarUrl ? {avatar_url: avatarUrl} : {}),
        // Pings only the members mentioned, never @everyone or roles
        allowed_mentions: {parse: [], users},
    };
    // Its images go as files: Solar's addresses are signed and expire, Discord keeps its own copy
    const files = (await Promise.all((message.attachments ?? []).map(a => readAttachment(a.id)))).filter(f => !!f);
    let body: string | FormData = JSON.stringify(payload);
    if (files.length) {
        const form = new FormData();
        form.append('payload_json', JSON.stringify({...payload, attachments: files.map((f, i) => ({id: i, filename: f.name}))}));
        files.forEach((f, i) => form.append(`files[${i}]`, new Blob([new Uint8Array(f.content)], {type: f.mime}), f.name));
        body = form;
    }
    const res = await fetchImpl(`${bridge.webhookUrl}?wait=true`, {
        method: 'POST',
        ...(typeof body === 'string' ? {headers: {'content-type': 'application/json'}} : {}),
        body,
        signal: AbortSignal.timeout(files.length ? 30_000 : 10_000),
    });
    if (!res.ok) {
        console.warn(`[bridge] Discord webhook answered ${res.status}`);
        return null;
    }
    const sent = await res.json().catch(() => null) as {id?: string} | null;
    if (sent?.id) await prisma.message.update({where: {id: message.id}, data: {discordID: sent.id}});
    return sent?.id ?? null;
}
