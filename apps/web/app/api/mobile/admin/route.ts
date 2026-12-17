import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {ADMIN_GROUPS, openAdminPages} from "@/lib/admin-pages";
import {openSettingsSections, SETTINGS_PATH} from "@/lib/settings-sections";
import {json, mobileSession} from "@/lib/mobileRoute";
import {WAITING_FOR_REVIEW} from "@/lib/mobileDocumentReview";

/**
 * The administration the member may reach from the mobile app: the same pages as the website's
 * menu (lib/admin-pages.ts, lib/settings-sections.ts), which the app opens signed in, and the
 * number of administrative files waiting for review, which it shows natively.
 */
export async function GET(req: Request) {
    if (!await mobileSession(req)) return json({error: "unauthorized"}, 401);
    const access = await getAccess();
    if (!access) return json({error: "forbidden"}, 403);
    const reviewsDocuments = can(access.permissions, "management.manage_accounts");
    return json({
        groups: [...ADMIN_GROUPS, {id: "settings", label: "Configuration"}],
        pages: [
            ...openAdminPages(access.permissions).map(p => ({id: p.id, label: p.label, path: p.url, group: p.group})),
            ...openSettingsSections(access.permissions).map(s => ({id: `settings-${s.id}`, label: s.label, path: `${SETTINGS_PATH}/${s.id}`, group: "settings"})),
        ],
        documentsToReview: reviewsDocuments ? await prisma.user.count({where: WAITING_FOR_REVIEW}) : null,
    });
}
