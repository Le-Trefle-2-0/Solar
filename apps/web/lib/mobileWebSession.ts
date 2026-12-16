/**
 * The website's pages inside the mobile app (app/api/mobile/web-session): which cookies the code
 * carries, and where it may lead.
 */

/** The session cookies of a Cookie header, as [name, value] (values as the header carries them) */
export function sessionCookies(header: string | null): [string, string][] {
    return (header ?? "").split(";")
        .map(part => part.trim())
        .filter(part => part.includes("="))
        .map(part => [part.slice(0, part.indexOf("=")), part.slice(part.indexOf("=") + 1)] as [string, string])
        .filter(([name, value]) => /^(__Secure-)?better-auth\.[\w.]+$/.test(name) && !!value && value.length < 4096);
}

/** Only one of Solar's own pages: never another site, nor an API route */
export function safeAppPath(to: string | null): string | null {
    if (!to || to.length > 512) return null;
    if (to !== "/app" && !/^\/app[/?#]/.test(to)) return null;
    // "/app//evil.example", a backslash or a control character could be read as another host
    if (to.includes("//") || to.includes("\\") || /[\u0000-\u001f\u007f]/.test(to)) return null;
    return to;
}
