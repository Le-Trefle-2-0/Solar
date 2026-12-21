import {deleteOwnAccountAction} from "@/app/actions/users";
import {actionAnswer, json, jsonBody, mobileSession} from "@/lib/mobileRoute";

/**
 * DELETE: the member closes their own account from the app (Paramètres › Supprimer mon compte),
 * as on the website (app/actions/users.ts, deleteOwnAccountAction), with the word they typed.
 */
export async function DELETE(req: Request) {
    const session = await mobileSession(req);
    if (!session) return json({error: "unauthorized"}, 401);
    const body = await jsonBody(req);
    return actionAnswer(await deleteOwnAccountAction(typeof body?.confirmation === "string" ? body.confirmation : ""));
}
