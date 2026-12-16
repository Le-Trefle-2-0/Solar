import {signAgreementsAction} from "@/app/actions/member-documents";
import {actionAnswer, json, jsonBody, mobileSession} from "@/lib/mobileRoute";

/**
 * The documents to sign (statutes, internal rules, the volunteers' privacy notice), signed from the
 * mobile app with the volunteer's full name: the website's action, which checks that everything
 * pending is signed at once and keeps the proof (address and client seen by the proxy).
 */
export async function POST(req: Request) {
    if (!await mobileSession(req)) return json({error: "unauthorized"}, 401);
    const body = await jsonBody(req);
    if (!body) return json({error: "invalid_body"}, 400);
    // The action's own schema checks the shape (strict)
    return actionAnswer(await signAgreementsAction(body as Parameters<typeof signAgreementsAction>[0]));
}
