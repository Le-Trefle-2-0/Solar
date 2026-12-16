import {createHash, randomBytes} from "node:crypto";
import {NextResponse} from "next/server";
import prisma from "@/lib/prisma";
import {auth} from "@/lib/auth";
import {json, MOBILE_CLIENT_HEADER, mobileSession} from "@/lib/mobileRoute";
import {takeToken} from "@/lib/security/actionRateLimit";
import {safeAppPath, sessionCookies} from "@/lib/mobileWebSession";

/**
 * The website's pages inside the mobile app, signed in (its administration, screens/admin): the
 * app's session lives in the keychain, not in the web view's cookies, and its cookies are httpOnly.
 * So the app asks here (POST, with its session) for a code valid one minute and once, and opens
 * GET ?code=…&to=/app/… in the web view: the code gives the view the same session cookies, then
 * leads to the page. The code is stored hashed; the session is checked again when it is used.
 */
const LIFETIME_MS = 60_000;
const KIND = "mobile-web-session";
const idOf = (code: string) => `${KIND}:${createHash("sha256").update(code).digest("hex")}`;
/**
 * Relative: the view stays on the host it called (the one its cookies are now set on), whatever
 * address the server knows itself by behind its proxy.
 */
function redirectTo(path: string) {
    return new NextResponse(null, {
        status: 303,
        headers: {Location: path, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer"},
    });
}
/** Secure cookies on the site served over HTTPS (not on a development server) */
const servedOverHttps = () => (process.env.BETTER_AUTH_URL || process.env.NEXT_PUBLIC_APP_URL || "").startsWith("https:");

export async function POST(req: Request) {
    const session = await mobileSession(req);
    if (!session) return json({error: "unauthorized"}, 401);
    if (!takeToken(`mobile-web:${session.user.id}`, {max: 60, windowMs: 60 * 60_000})) return json({error: "too_many_requests"}, 429);
    const cookies = sessionCookies(req.headers.get("cookie"));
    if (!cookies.length) return json({error: "unauthorized"}, 401);
    const code = randomBytes(32).toString("base64url");
    const now = new Date();
    await prisma.verification.deleteMany({where: {identifier: KIND, expiresAt: {lt: now}}});
    await prisma.verification.create({
        data: {id: idOf(code), identifier: KIND, value: JSON.stringify(cookies), expiresAt: new Date(now.getTime() + LIFETIME_MS), createdAt: now, updatedAt: now},
    });
    return json({code});
}

export async function GET(req: Request) {
    const url = new URL(req.url);
    const code = url.searchParams.get("code");
    const to = safeAppPath(url.searchParams.get("to"));
    // The address carried a code: neither kept nor passed on (redirectTo's headers)
    const failed = () => redirectTo("/auth/sign-in");
    // Only the app's web view, which sends its header with this first request: a link opened in a
    // browser cannot, so it cannot sign that browser into the account that asked for the code
    if (req.headers.get(MOBILE_CLIENT_HEADER) !== "mobile") return failed();
    if (!code || code.length > 100 || !to) return failed();

    const id = idOf(code);
    const row = await prisma.verification.findUnique({where: {id}});
    // Used once: only the request that deletes it may use it
    const taken = row ? await prisma.verification.deleteMany({where: {id, expiresAt: {gt: new Date()}}}) : null;
    if (!row || taken?.count !== 1) return failed();

    let cookies: [string, string][];
    try {
        cookies = sessionCookies((JSON.parse(row.value) as [string, string][]).map(([n, v]) => `${n}=${v}`).join("; "));
    } catch {
        return failed();
    }
    // Still a valid session (not signed out meanwhile)
    const session = await auth.api.getSession({headers: new Headers({cookie: cookies.map(([n, v]) => `${n}=${v}`).join("; ")})});
    if (!session) return failed();

    const res = redirectTo(to);
    for (const [name, value] of cookies) {
        // Stored as the header carried them (encoded): Next encodes the value it sets
        let decoded: string;
        try {
            decoded = decodeURIComponent(value);
        } catch {
            return failed();
        }
        res.cookies.set(name, decoded, {
            httpOnly: true,
            secure: name.startsWith("__Secure-") || servedOverHttps(),
            sameSite: "lax",
            path: "/",
            expires: new Date(session.session.expiresAt),
        });
    }
    return res;
}
