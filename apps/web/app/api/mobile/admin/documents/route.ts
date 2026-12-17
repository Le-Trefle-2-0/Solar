import prisma from "@/lib/prisma";
import {mayReviewDocuments, REVIEW_SELECT, toReview, WAITING_FOR_REVIEW} from "@/lib/mobileDocumentReview";
import {json, mobileSession} from "@/lib/mobileRoute";

/**
 * The administrative files waiting for review (Bénévoles on the website), oldest first, for account
 * managers in the mobile app: who sent them, their identity, and each document with its file.
 */
export async function GET(req: Request) {
    if (!await mobileSession(req)) return json({error: "unauthorized"}, 401);
    if (!await mayReviewDocuments()) return json({error: "forbidden"}, 403);
    const users = await prisma.user.findMany({
        where: WAITING_FOR_REVIEW,
        orderBy: {documentsSentAt: "asc"},
        take: 200,
        select: REVIEW_SELECT,
    });
    return json({
        users: users.map(toReview),
    });
}
