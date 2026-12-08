import {NextResponse} from "next/server";
import prisma from "@/lib/prisma";
import {auth} from "@/lib/auth";
import {hitSchema, recordHit, type AudienceStore} from "@/lib/audience/hit";
import {takeToken} from "@/lib/security/actionRateLimit";
import {clientAddressFromForwarded} from "@/lib/security/clientAddress";
import {BodyTooLarge, readTextWithin} from "@/lib/security/bodyLimit";

/**
 * Audience du site: the hits of the public site's pages (components/audience-tracker.tsx). No
 * cookie is set or read but the session's, to leave out members of the association; the IP address
 * only limits how many hits one browser may send, in memory, and is never stored.
 */

const HOUR = 60 * 60 * 1000;
const HITS_PER_HOUR = {max: 600, windowMs: HOUR};

const store: AudienceStore = {
    findVisit: (id) => prisma.siteVisit.findUnique({where: {id}, select: {lastAt: true, pageCount: true}}),
    async createVisit(data, first) {
        await prisma.siteVisit.create({data: {...data, pages: {create: {position: 1, path: first.path, at: first.at}}}})
            // The same first page sent twice (a reload before the answer): the visit is there already
            .catch(e => {
                if ((e as {code?: string}).code !== "P2002") throw e;
            });
    },
    async addPage(visitId, page) {
        try {
            await prisma.sitePageView.create({data: {visitId, ...page}});
        } catch (e) {
            if ((e as {code?: string}).code === "P2002") return;
            throw e;
        }
        const visit = await prisma.siteVisit.findUnique({where: {id: visitId}, select: {pageCount: true}});
        await prisma.siteVisit.update({
            where: {id: visitId},
            data: {lastAt: page.at, pageCount: Math.max(visit?.pageCount ?? 1, page.position)},
        });
    },
    async setDuration(visitId, position, ms) {
        await prisma.sitePageView.updateMany({where: {visitId, position}, data: {durationMs: ms}});
    },
    async deleteVisit(visitId) {
        // Its pages go with it (cascade)
        await prisma.siteVisit.deleteMany({where: {id: visitId}});
    },
};

const isMember = (cookie: string | null) => /(^|;\s*)(__Secure-)?better-auth\.session_token=/.test(cookie ?? "");

export async function POST(req: Request) {
    const ip = clientAddressFromForwarded(req.headers.get("x-forwarded-for")) || "unknown";
    if (!takeToken(`audience:${ip}`, HITS_PER_HOUR)) return new NextResponse(null, {status: 429});

    let body: unknown;
    try {
        // Sent with navigator.sendBeacon, as text: no preflight
        body = JSON.parse(await readTextWithin(req, 4 * 1024));
    } catch (e) {
        return new NextResponse(null, {status: e instanceof BodyTooLarge ? 413 : 400});
    }
    const hit = hitSchema.safeParse(body);
    if (!hit.success) return new NextResponse(null, {status: 400});

    try {
        // Erasing a visit takes a real session, checked; counting only needs to know a member is there
        const member = hit.data.k === "forget"
            ? !!(await auth.api.getSession({headers: req.headers}).catch(() => null))
            : isMember(req.headers.get("cookie"));
        await recordHit(hit.data, {
            userAgent: req.headers.get("user-agent"),
            mobileHint: req.headers.get("sec-ch-ua-mobile"),
            acceptLanguage: req.headers.get("accept-language"),
            fetchSite: req.headers.get("sec-fetch-site"),
            member,
            // Global Privacy Control: the browser asks every site not to follow its user
            optedOut: req.headers.get("sec-gpc") === "1",
        }, store);
    } catch (e) {
        console.warn("[audience] hit not stored:", e);
    }
    // Nothing to read in the answer, whatever happened
    return new NextResponse(null, {status: 204});
}
