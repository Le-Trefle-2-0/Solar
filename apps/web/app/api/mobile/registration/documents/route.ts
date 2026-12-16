import {submitDocumentsAction} from "@/app/actions/users";
import {actionAnswer, json, jsonBody, mobileSession} from "@/lib/mobileRoute";

const FIELDS = [
    "firstName", "lastName", "birthDate", "phoneNumber",
    "addressStreet", "addressNumber", "addressPostalCode", "addressCity",
    "idCardFileId", "casierFileId",
] as const;

/**
 * The administrative file sent from the mobile app: the same server action as the website's
 * dialog, which checks it all (fields, files uploaded by this volunteer, nothing missing). The
 * documents were uploaded first through /api/files, watermarked by the app.
 */
export async function POST(req: Request) {
    if (!await mobileSession(req)) return json({error: "unauthorized"}, 401);
    const body = await jsonBody(req);
    if (!body) return json({error: "invalid_body"}, 400);
    const data: Partial<Record<typeof FIELDS[number], string>> = {};
    for (const field of FIELDS) {
        const value = body[field];
        if (value === undefined || value === null) continue;
        if (typeof value !== "string" || value.length > 200) return json({error: "invalid_body"}, 400);
        data[field] = value;
    }
    return actionAnswer(await submitDocumentsAction(data));
}
