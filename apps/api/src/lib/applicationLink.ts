import {createHmac, timingSafeEqual} from 'crypto';

/**
 * The private link of an application (/candidature/<id>?s=<signature>): the person follows it,
 * answers and books their interview there, without an account. Signed with the server's secret,
 * so it can be given again in every e-mail; only those e-mails carry it. Same code in
 * apps/web/lib/security/applicationLink.ts (the tests share one expected value).
 */
export function applicationSignature(id: string, secret = process.env.INTERNAL_API_SECRET || ''): string {
    if (!secret) throw new Error('INTERNAL_API_SECRET is required to sign application links');
    return createHmac('sha256', secret).update(`recruitment-application:${id}`).digest('base64url');
}

export function isValidApplicationLink(id: unknown, signature: unknown, secret = process.env.INTERNAL_API_SECRET || ''): id is string {
    if (typeof id !== 'string' || typeof signature !== 'string' || !id || id.length > 64 || !secret) return false;
    const expected = Buffer.from(applicationSignature(id, secret));
    const given = Buffer.from(signature);
    return expected.length === given.length && timingSafeEqual(expected, given);
}

export function applicationLink(appUrl: string, id: string, secret?: string): string {
    return `${appUrl.replace(/\/$/, '')}/candidature/${id}?s=${applicationSignature(id, secret)}`;
}
