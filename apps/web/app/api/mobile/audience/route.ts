import {getAudienceReport, type AudiencePeriod} from "@/app/actions/audience";
import {summarizeAudience} from "@/lib/audience/summary";
import {json, mobileSession} from "@/lib/mobileRoute";

const PERIODS = [7, 30, 90, 365];

/**
 * Administration › Audience du site in the mobile app: the website's report (app/actions/audience.ts,
 * management.view_audience), written out and shortened to what a phone shows (lib/audience/summary).
 */
export async function GET(req: Request) {
    if (!await mobileSession(req)) return json({error: "unauthorized"}, 401);
    const days = Number(new URL(req.url).searchParams.get("days") ?? 30);
    if (!PERIODS.includes(days)) return json({error: "Période inconnue."}, 400);

    const res = await getAudienceReport(days as AudiencePeriod);
    if ("error" in res) return json({error: res.error}, 403);
    return json(summarizeAudience(res.report));
}
