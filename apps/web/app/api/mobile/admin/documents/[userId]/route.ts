import {rejectDocumentAction, validateDocumentsAction} from "@/app/actions/users";
import {actionAnswer, json, jsonBody, mobileSession} from "@/lib/mobileRoute";
import {findReviewed, mayReviewDocuments, toReview} from "@/lib/mobileDocumentReview";

type Ctx = {params: Promise<{userId: string}>};
const fileId = (v: unknown) => typeof v === "string" ? v : v === null ? null : undefined;

/**
 * One volunteer's file, whatever its state: after one document is refused (the file then
 * « rejected »), the other one is still to be reviewed.
 */
export async function GET(req: Request, {params}: Ctx) {
    if (!await mobileSession(req)) return json({error: "unauthorized"}, 401);
    if (!await mayReviewDocuments()) return json({error: "forbidden"}, 403);
    const {userId} = await params;
    if (typeof userId !== "string" || userId.length > 64) return json({error: "not_found"}, 404);
    const user = await findReviewed(userId);
    return user ? json({user: toReview(user)}) : json({error: "not_found"}, 404);
}

/**
 * Validates or refuses a volunteer's documents from the mobile app: the website's actions, which
 * check the permission (management.manage_accounts) and that the files examined are still the
 * ones sent (#254).
 *   {action: "validate", type: "idCard" | "casier" | "all", examined: {idCard?, casier?}}
 *   {action: "reject", type: "idCard" | "casier", reason, examinedFileId}
 */
export async function POST(req: Request, {params}: Ctx) {
    if (!await mobileSession(req)) return json({error: "unauthorized"}, 401);
    const {userId} = await params;
    const body = await jsonBody(req);
    if (!body || typeof userId !== "string" || userId.length > 64) return json({error: "invalid_body"}, 400);

    if (body.action === "validate") {
        const type = body.type;
        if (type !== "idCard" && type !== "casier" && type !== "all") return json({error: "invalid_body"}, 400);
        const examined = (body.examined ?? {}) as Record<string, unknown>;
        return actionAnswer(await validateDocumentsAction(userId, type, {idCard: fileId(examined.idCard), casier: fileId(examined.casier)}));
    }
    if (body.action === "reject") {
        const type = body.type;
        const reason = typeof body.reason === "string" ? body.reason.trim() : "";
        if (type !== "idCard" && type !== "casier") return json({error: "invalid_body"}, 400);
        if (!reason || reason.length > 500) return json({error: "Indiquez la raison du refus (500 caractères au plus)."}, 400);
        return actionAnswer(await rejectDocumentAction(userId, type, reason, fileId(body.examinedFileId)));
    }
    return json({error: "invalid_body"}, 400);
}
