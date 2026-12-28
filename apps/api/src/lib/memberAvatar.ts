import {createHash, createHmac, timingSafeEqual} from 'crypto';
import sharp from 'sharp';
import {attachmentExpiry, isDiscordMediaUrl, sniffImage} from './attachments.js';

/**
 * A member's Solar photo, for Discord to show beside their messages of the volunteers' chat
 * (volunteersBridge.ts). Photos are kept in the account as data URLs, which Discord does not take:
 * it gets a signed address on the API that lasts a day at most, and keeps its own copy. The
 * photo is re-encoded, small and without its metadata.
 */

const SIDE = 256;
const MAX_PIXELS = 60_000_000;
const SECRET = () => process.env.ATTACHMENT_SECRET || process.env.INTERNAL_API_SECRET || '';

/** Changes with the photo, so that Discord never shows the former one from its cache */
export const avatarVersion = (image: string) => createHash('sha256').update(image).digest('hex').slice(0, 16);

const sign = (userId: string, version: string, expires: number, secret: string) =>
    createHmac('sha256', secret).update(`member-avatar:${userId}:${version}:${expires}`).digest('base64url');

/** The API's address as seen from outside; null when Discord could not reach it (development) */
export function publicApiUrl(value = process.env.NEXT_PUBLIC_API_URL): string | null {
    return value?.startsWith('https://') ? value.replace(/\/$/, '') : null;
}

/** The address Discord reads a member's photo at; null without a photo or a public API address */
export function memberAvatarUrl(userId: string, image: string | null, base = publicApiUrl(), now = Date.now(), secret = SECRET()): string | null {
    if (!image) return null;
    if (isDiscordMediaUrl(image)) return image;
    if (!image.startsWith('data:image/') || !base || !secret) return null;
    const v = avatarVersion(image);
    const e = attachmentExpiry(now);
    return `${base}/v1/avatars/${encodeURIComponent(userId)}?v=${v}&e=${e}&s=${sign(userId, v, e, secret)}`;
}

export function isValidAvatarLink(userId: string, version: unknown, expires: unknown, signature: unknown, now = Date.now(), secret = SECRET()): boolean {
    if (!secret || typeof version !== 'string' || typeof signature !== 'string') return false;
    const e = Number(expires);
    if (!Number.isInteger(e) || e * 1000 < now) return false;
    const expected = Buffer.from(sign(userId, version, e, secret));
    const given = Buffer.from(signature);
    return expected.length === given.length && timingSafeEqual(expected, given);
}

/** The photo as a small square PNG; null when it is not an image Solar takes */
export async function renderAvatar(image: string): Promise<Buffer | null> {
    const data = /^data:image\/[a-z+.-]+;base64,(.+)$/s.exec(image);
    const input = data && Buffer.from(data[1], 'base64');
    if (!input || !sniffImage(input)) return null;
    return sharp(input, {limitInputPixels: MAX_PIXELS}).rotate().resize(SIDE, SIDE, {fit: 'cover'}).png().toBuffer().catch(() => null);
}
