import {createHmac, timingSafeEqual} from 'crypto';
import sharp, {type Metadata} from 'sharp';
import {prisma} from '../prisma.js';
import {PUBLIC_CHANNEL_ID, VOLUNTEERS_CHANNEL_ID} from './channelAccess.js';
import {isDirectChannel} from './directMessages.js';

/**
 * Images in Solar's chats. A member uploads one (POST /v1/attachments), then sends it with a
 * message; images sent on Discord (the volunteers' chat, a Discord écoute) are copied here rather
 * than linked, as Discord's addresses expire. Every image is checked from its own bytes and
 * re-encoded (turned upright, at most 2560 px), which drops what it carried besides the picture:
 * place, device, date. GIFs are kept as they are once checked (moving, and nothing else inside).
 *
 * They are read through signed addresses that last a day or two (as Discord's): <img> needs no
 * sign-in, the app and the bot use the same address, and one passed on stops working.
 */

export const ATTACHMENT_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
export type AttachmentMime = typeof ATTACHMENT_MIME[number];
/** As uploaded, before re-encoding */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_MESSAGE = 4;
const MAX_SIDE = 2560;
/** A picture larger than this (in pixels, every frame of a GIF together) is refused: a decompression bomb */
const MAX_PIXELS = 60_000_000;
/** Uploaded and never sent, or its message deleted: erased after this */
const ORPHAN_AFTER_MS = 60 * 60 * 1000;

export class AttachmentRefused extends Error {
    constructor(readonly code: 'unsupported_type' | 'too_large' | 'not_an_image' | 'download_failed') {
        super(code);
    }
}

/** The type an image really is, from its first bytes (never from its name or declared type) */
export function sniffImage(content: Buffer): AttachmentMime | null {
    const starts = (bytes: number[], offset = 0) => bytes.every((b, i) => content[offset + i] === b);
    if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
    if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
    if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
    if (starts([0x47, 0x49, 0x46, 0x38]) && (content[4] === 0x37 || content[4] === 0x39) && content[5] === 0x61) return 'image/gif';
    return null;
}

const EXTENSION: Record<AttachmentMime, string> = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif'};

/** A file name to show and download under: the given one tidied, with the extension of what it is */
export function attachmentName(given: string | null | undefined, mime: AttachmentMime): string {
    const base = (given || 'image').replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[^\p{L}\p{N} _.-]+/gu, '_').trim().slice(0, 80) || 'image';
    return `${base}.${EXTENSION[mime]}`;
}

export interface ProcessedImage {
    content: Buffer;
    mime: AttachmentMime;
    width: number | null;
    height: number | null;
}

/** Checks an image and re-encodes it without its metadata (a GIF: checked, kept as it is) */
export async function processImage(input: Buffer): Promise<ProcessedImage> {
    if (input.length > MAX_ATTACHMENT_BYTES) throw new AttachmentRefused('too_large');
    const mime = sniffImage(input);
    if (!mime) throw new AttachmentRefused('unsupported_type');
    let meta: Metadata;
    try {
        meta = await sharp(input, {animated: mime === 'image/gif' || mime === 'image/webp', limitInputPixels: MAX_PIXELS}).metadata();
    } catch {
        throw new AttachmentRefused('not_an_image');
    }
    const width = meta.width ?? null;
    const height = meta.pageHeight ?? meta.height ?? null;
    if (mime === 'image/gif') return {content: input, mime, width, height};

    const animated = (meta.pages ?? 1) > 1;
    let image = sharp(input, {animated, limitInputPixels: MAX_PIXELS})
        .rotate()
        .resize({width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true});
    image = mime === 'image/jpeg' ? image.jpeg({quality: 85, mozjpeg: true})
        : mime === 'image/png' ? image.png({compressionLevel: 9})
            : image.webp({quality: 85});
    try {
        const {data, info} = await image.toBuffer({resolveWithObject: true});
        return {content: data, mime, width: info.width, height: info.pageHeight ?? info.height};
    } catch {
        throw new AttachmentRefused('not_an_image');
    }
}

/** What clients get of an attachment: the image's signed address and what to lay it out with */
export interface AttachmentView {
    id: string;
    name: string;
    mime: string;
    size: number;
    width: number | null;
    height: number | null;
    /** Signed path on the API (/v1/attachments/…), to prefix with its address */
    url: string;
}

type AttachmentRow = {id: string; name: string; mime: string; size: number; width: number | null; height: number | null};

const SECRET = () => process.env.ATTACHMENT_SECRET || process.env.INTERNAL_API_SECRET || '';
const HALF_DAY = 12 * 3600;

/** Valid until the end of the next half-day (between 12 and 24 hours): the same address all morning, for the cache */
export function attachmentExpiry(now = Date.now()): number {
    return (Math.floor(now / 1000 / HALF_DAY) + 2) * HALF_DAY;
}

export function attachmentSignature(id: string, expires: number, secret = SECRET()): string {
    if (!secret) throw new Error('ATTACHMENT_SECRET (or INTERNAL_API_SECRET) is required to sign image addresses');
    return createHmac('sha256', secret).update(`attachment:${id}:${expires}`).digest('base64url');
}

export function attachmentPath(id: string, now = Date.now(), secret = SECRET()): string {
    const e = attachmentExpiry(now);
    return `/v1/attachments/${encodeURIComponent(id)}?e=${e}&s=${attachmentSignature(id, e, secret)}`;
}

export function isValidAttachmentLink(id: unknown, expires: unknown, signature: unknown, now = Date.now(), secret = SECRET()): boolean {
    if (typeof id !== 'string' || !id || id.length > 64 || typeof signature !== 'string' || !secret) return false;
    const e = Number(expires);
    if (!Number.isInteger(e) || e * 1000 < now) return false;
    const expected = Buffer.from(attachmentSignature(id, e, secret));
    const given = Buffer.from(signature);
    return expected.length === given.length && timingSafeEqual(expected, given);
}

export function toAttachmentView(row: AttachmentRow, now = Date.now()): AttachmentView {
    return {id: row.id, name: row.name, mime: row.mime, size: row.size, width: row.width, height: row.height, url: attachmentPath(row.id, now)};
}

export const ATTACHMENT_SELECT = {id: true, name: true, mime: true, size: true, width: true, height: true} as const;

/** Stores a checked image, not yet attached to a message */
export async function storeAttachment(image: ProcessedImage, name: string | null | undefined, uploadedById: string | null): Promise<AttachmentRow> {
    const filename = attachmentName(name, image.mime);
    const file = await prisma.file.create({
        data: {filename, content: new Uint8Array(image.content), mime: image.mime, size: image.content.length, uploadedById},
        select: {id: true},
    });
    return prisma.messageAttachment.create({
        data: {fileId: file.id, uploadedById, name: filename, mime: image.mime, size: image.content.length, width: image.width, height: image.height},
        select: ATTACHMENT_SELECT,
    });
}

/**
 * Where members may send images: the volunteers' chats, the permanences' chats and direct
 * conversations. Never in an écoute: what a volunteer shows there would stay with a stranger,
 * and the person listened to only sends some through Discord (checked the same way).
 */
export function channelTakesAttachments(channelId: string, isPermanence: boolean, isTicket: boolean): boolean {
    if (isTicket) return false;
    return channelId === PUBLIC_CHANNEL_ID || channelId === VOLUNTEERS_CHANNEL_ID || isDirectChannel(channelId) || isPermanence;
}

/**
 * Attaches the member's own uploaded images, not sent yet, to their message. False if one of
 * them is not theirs, already sent, or gone: the message is then not sent.
 */
export async function claimAttachments(ids: string[], uploadedById: string): Promise<boolean> {
    if (!ids.length) return true;
    const found = await prisma.messageAttachment.count({where: {id: {in: ids}, uploadedById, messageId: null}});
    return found === new Set(ids).size;
}

export async function linkAttachments(ids: string[], messageId: number): Promise<AttachmentView[]> {
    if (!ids.length) return [];
    await prisma.messageAttachment.updateMany({where: {id: {in: ids}, messageId: null}, data: {messageId}});
    const rows = await prisma.messageAttachment.findMany({where: {messageId}, orderBy: {createdAt: 'asc'}, select: ATTACHMENT_SELECT});
    return rows.map(r => toAttachmentView(r));
}

/** The attachments of these messages, by message, in the order they were added */
export async function attachmentsOf(messageIds: number[]): Promise<Map<number, AttachmentView[]>> {
    const byMessage = new Map<number, AttachmentView[]>();
    if (!messageIds.length) return byMessage;
    const rows = await prisma.messageAttachment.findMany({
        where: {messageId: {in: messageIds}},
        orderBy: {createdAt: 'asc'},
        select: {...ATTACHMENT_SELECT, messageId: true},
    });
    const now = Date.now();
    for (const {messageId, ...row} of rows) {
        const list = byMessage.get(messageId!) ?? [];
        list.push(toAttachmentView(row, now));
        byMessage.set(messageId!, list);
    }
    return byMessage;
}

/** Uploaded and never sent, or their message deleted (by its author, a purge, the retention): erased */
export async function purgeOrphanAttachments(now = new Date()): Promise<number> {
    const orphans = await prisma.messageAttachment.findMany({
        where: {messageId: null, createdAt: {lt: new Date(now.getTime() - ORPHAN_AFTER_MS)}},
        select: {fileId: true},
        take: 500,
    });
    if (!orphans.length) return 0;
    // The attachment goes with its file
    return (await prisma.file.deleteMany({where: {id: {in: orphans.map(o => o.fileId)}}})).count;
}

/** Discord's own addresses for attachments: the only ones downloaded from (never any address a message gives) */
const DISCORD_MEDIA_HOSTS = new Set(['cdn.discordapp.com', 'media.discordapp.net']);

export function isDiscordMediaUrl(url: string): boolean {
    try {
        const u = new URL(url);
        return u.protocol === 'https:' && DISCORD_MEDIA_HOSTS.has(u.hostname);
    } catch {
        return false;
    }
}

/** Copies an image sent on Discord into Solar (checked and re-encoded as an upload) */
export async function ingestDiscordImage(url: string, name: string | null | undefined, fetchImpl: typeof fetch = fetch): Promise<AttachmentRow> {
    if (!isDiscordMediaUrl(url)) throw new AttachmentRefused('download_failed');
    let res: Response;
    try {
        res = await fetchImpl(url, {signal: AbortSignal.timeout(15_000), redirect: 'error'});
    } catch {
        throw new AttachmentRefused('download_failed');
    }
    if (!res.ok || !res.body) throw new AttachmentRefused('download_failed');
    if (Number(res.headers.get('content-length') || 0) > MAX_ATTACHMENT_BYTES) throw new AttachmentRefused('too_large');
    // Read with a cap, whatever the length announced
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        total += chunk.length;
        if (total > MAX_ATTACHMENT_BYTES) throw new AttachmentRefused('too_large');
        chunks.push(Buffer.from(chunk));
    }
    return storeAttachment(await processImage(Buffer.concat(chunks)), name, null);
}

/** The bytes of an image, for the bot to send it on to Discord */
export async function attachmentContent(id: string): Promise<{name: string; mime: string; content: Buffer} | null> {
    const row = await prisma.messageAttachment.findUnique({where: {id}, select: {name: true, mime: true, file: {select: {content: true}}}});
    return row ? {name: row.name, mime: row.mime, content: Buffer.from(row.file.content)} : null;
}

/**
 * Copies a Discord message's images into Solar, at most MAX_ATTACHMENTS_PER_MESSAGE; what is not
 * an image (a PDF, a video), or cannot be read, is given back as its link. `refused`: those
 * turned down, with why (an écoute tells the user).
 */
export async function copyDiscordAttachments(
    attachments: {url: string; name?: string | null}[],
    ingest: typeof ingestDiscordImage = ingestDiscordImage,
): Promise<{ids: string[]; links: string[]; refused: {name: string; reason: AttachmentRefused['code'] | 'too_many'}[]}> {
    const ids: string[] = [];
    const links: string[] = [];
    const refused: {name: string; reason: AttachmentRefused['code'] | 'too_many'}[] = [];
    for (const a of attachments) {
        const name = a.name || 'fichier';
        if (!isDiscordMediaUrl(a.url)) continue;
        if (ids.length >= MAX_ATTACHMENTS_PER_MESSAGE) {
            refused.push({name, reason: 'too_many'});
            links.push(a.url);
            continue;
        }
        try {
            ids.push((await ingest(a.url, a.name)).id);
        } catch (e) {
            refused.push({name, reason: e instanceof AttachmentRefused ? e.code : 'download_failed'});
            links.push(a.url);
        }
    }
    return {ids, links, refused};
}
