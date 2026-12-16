import prisma from "@/lib/prisma";

/**
 * Which way applications go, for every recruitment at once (Administration › Recrutement):
 * - "email" (the default, as before): the answers are e-mailed to the recruitment's address
 *   and posted on its Discord webhook; Solar keeps nothing;
 * - "solar": the application is kept in Solar and handled there (steps, messages, interviews,
 *   invitation), the e-mail and Discord only say it arrived.
 * Switching back to "email" keeps the applications already in Solar; their pages are hidden.
 */
export const RECRUITMENT_WORKFLOW_KEY = "recruitment.workflow";
export type RecruitmentWorkflow = "email" | "solar";

export async function recruitmentWorkflow(): Promise<RecruitmentWorkflow> {
    try {
        const row = await prisma.settings.findUnique({where: {key: RECRUITMENT_WORKFLOW_KEY}});
        return row?.value === "solar" ? "solar" : "email";
    } catch (e) {
        console.error("[recruitments] workflow setting unreadable:", e instanceof Error ? e.message : e);
        return "email";
    }
}

export const usesSolarApplications = async () => (await recruitmentWorkflow()) === "solar";
