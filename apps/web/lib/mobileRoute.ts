import {NextResponse} from "next/server";
import {auth} from "@/lib/auth";

/**
 * The mobile app's routes (app/api/mobile/…): the app sends its session cookie, as it does to
 * /api/auth. A change is accepted only with the app's own header: a page on another site cannot
 * add it without the browser asking first (a preflight this server never answers), so a visit
 * elsewhere cannot make a signed-in browser submit or validate anything.
 */
export const MOBILE_CLIENT_HEADER = "x-solar-client";

export const json = (body: unknown, status = 200) => NextResponse.json(body, {status, headers: {"Cache-Control": "no-store"}});

/** The session of the request, or null (signed out, or a change without the app's header). */
export async function mobileSession(req: Request) {
    if (req.method !== "GET" && req.headers.get(MOBILE_CLIENT_HEADER) !== "mobile") return null;
    return auth.api.getSession({headers: req.headers});
}

/** The JSON body as an object, or null */
export async function jsonBody(req: Request): Promise<Record<string, unknown> | null> {
    if (!req.headers.get("content-type")?.startsWith("application/json")) return null;
    const body = await req.json().catch(() => null);
    return body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : null;
}

/** A server action's answer as HTTP: its error refused (403 when it is about access), or 200 */
export function actionAnswer(result: {error?: string; success?: boolean} & Record<string, unknown>) {
    if (!result.error) return json(result);
    return json({error: result.error}, result.error === "Unauthorized" ? 403 : 400);
}
