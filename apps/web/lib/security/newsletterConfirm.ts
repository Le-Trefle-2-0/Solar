import {createHmac, timingSafeEqual} from "crypto";

/**
 * Double opt-in of the public newsletter: an address is added only from the link sent to it, so
 * nobody can subscribe someone else. The link carries the address and an expiry, signed: nothing
 * is stored until it is followed.
 */

export const CONFIRM_LINK_MS = 7 * 24 * 60 * 60 * 1000;

function sign(email: string, exp: number, secret: string): string {
    return createHmac("sha256", secret).update(`newsletter-confirm:${email}:${exp}`).digest("base64url");
}

export function confirmLinkParams(email: string, now = Date.now(), secret = process.env.INTERNAL_API_SECRET || "") {
    if (!secret) throw new Error("INTERNAL_API_SECRET is required to sign newsletter confirmation links");
    const exp = now + CONFIRM_LINK_MS;
    return {e: Buffer.from(email, "utf8").toString("base64url"), x: String(exp), s: sign(email, exp, secret)};
}

/** The confirmed address, or null (forged, altered or expired link) */
export function confirmedEmail(e: unknown, x: unknown, s: unknown, now = Date.now(), secret = process.env.INTERNAL_API_SECRET || ""): string | null {
    if (typeof e !== "string" || typeof x !== "string" || typeof s !== "string" || !secret || e.length > 400) return null;
    const exp = Number(x);
    if (!Number.isSafeInteger(exp) || exp < now) return null;
    const email = Buffer.from(e, "base64url").toString("utf8");
    const expected = Buffer.from(sign(email, exp, secret));
    const given = Buffer.from(s);
    return expected.length === given.length && timingSafeEqual(expected, given) ? email : null;
}
