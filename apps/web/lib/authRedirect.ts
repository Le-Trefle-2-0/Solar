/*
 * Where a sign-in leads, for the server (after Discord) and the sign-in page alike: no Node API here.
 */

/** The query parameter the sign-in pages read to show the code step (two-factor authentication) */
export const TWO_FACTOR_PARAM = "a2f";

/**
 * A page of this site to go to once signed in: a path (« /app/… »), never another site (« //x »,
 * « https://x », « /\x »), else the app's home.
 */
export function safeDestination(value: string | null | undefined): string {
    if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/app";
    if (/[\u0000-\u001f]/.test(value)) return "/app";
    return value;
}

/**
 * Where the browser goes once Discord is done and the code is still to be typed. On the website
 * (and the desktop app, which shows it), the sign-in page at the code step, then the page the
 * sign-in was for; in the mobile app (a `solar://` link), the same link with `a2f=1`, the
 * challenge cookie travelling with it (the Expo plugin adds the cookies to such links).
 */
export function twoFactorLocation(location: string | null | undefined, baseURL: string): string {
    const site = new URL(baseURL).origin;
    let target: URL;
    try {
        target = new URL(location || "/app", site);
    } catch {
        target = new URL("/app", site);
    }
    if (target.protocol !== "http:" && target.protocol !== "https:") {
        target.searchParams.set(TWO_FACTOR_PARAM, "1");
        return target.toString();
    }
    const page = new URL("/auth/sign-in", site);
    page.searchParams.set(TWO_FACTOR_PARAM, "1");
    const next = target.origin === site ? safeDestination(target.pathname + target.search) : "/app";
    if (next !== "/app") page.searchParams.set("callbackURL", next);
    return page.toString();
}
