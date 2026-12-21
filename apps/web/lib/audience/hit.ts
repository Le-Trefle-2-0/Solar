import {z} from "zod";
import {
    browserOf,
    deviceOf,
    isServerTimezone,
    languageOf,
    looksAutomated,
    MAX_PAGE_DURATION_MS,
    normalisePath,
    osOf,
    regionOfTimezone,
    sourceOf,
    VISIT_IDLE_MS,
} from "./classify";

/**
 * What the public site's pages send (components/audience-tracker.tsx) and how it is stored. The
 * browser has already reduced it: the referring site's host only, the campaign parameters only (no
 * other part of the address), the path without its query string.
 */

const id = z.string().regex(/^[A-Za-z0-9_-]{16,40}$/);
const short = z.string().trim().max(100).nullish();

const view = z.object({
    k: z.literal("view"),
    v: id,
    n: z.number().int().min(1).max(500),
    p: z.string().max(2000),
    // First page only: where the visit came from
    r: short,
    us: short,
    um: short,
    uc: short,
    ads: z.boolean().optional(),
    tz: z.string().max(60).nullish(),
    l: z.string().max(35).nullish(),
}).strict();

const leave = z.object({
    k: z.literal("leave"),
    v: id,
    n: z.number().int().min(1).max(500),
    ms: z.number().int().min(0).max(24 * 3600_000),
}).strict();

/** The visit of this tab ended with a sign-in to Solar: a member's browsing, erased (components/audience-forget.tsx) */
const forget = z.object({
    k: z.literal("forget"),
    v: id,
}).strict();

export const hitSchema = z.discriminatedUnion("k", [view, leave, forget]);
export type Hit = z.infer<typeof hitSchema>;

export type Visitor = {
    userAgent: string | null; mobileHint?: string | null; member: boolean; optedOut: boolean;
    acceptLanguage?: string | null; fetchSite?: string | null;
};

/** The storage the hits need (Prisma in the route, memory in the tests). */
export type AudienceStore = {
    findVisit(id: string): Promise<{lastAt: Date; pageCount: number} | null>;
    createVisit(data: VisitRow, firstPage: {path: string; at: Date}): Promise<void>;
    addPage(visitId: string, page: {position: number; path: string; at: Date}): Promise<void>;
    setDuration(visitId: string, position: number, ms: number): Promise<void>;
    deleteVisit(visitId: string): Promise<void>;
};

export type VisitRow = {
    id: string; startedAt: Date; lastAt: Date; entryPath: string; source: string; referrerHost: string | null;
    utmSource: string | null; utmMedium: string | null; utmCampaign: string | null; device: string;
    browser: string | null; os: string | null; region: string | null; language: string | null;
};

/** A visit no longer takes new pages this long after its last one (the browser starts a new one after 30 minutes). */
const VISIT_CLOSED_AFTER_MS = VISIT_IDLE_MS * 4;

export type HitOutcome = "stored" | "ignored" | "erased";

/**
 * Stores a hit, or ignores it: a robot (classify.ts, looksAutomated; or a first page from a device on
 * universal time, as data-centre machines are), a member of the association signed in (their own browsing
 * would weigh on the figures), a visitor who opted out, a path never counted, or a page of a visit
 * that is unknown or long over. A visit that ended with a sign-in to Solar is erased, its pages with
 * it: the browsing of a member, even signed out while it lasted; only a session checked by the server
 * erases one, and only the visit of its own tab (an id nobody else has).
 */
export async function recordHit(hit: Hit, visitor: Visitor, store: AudienceStore, now = new Date()): Promise<HitOutcome> {
    if (hit.k === "forget") {
        if (!visitor.member) return "ignored";
        await store.deleteVisit(hit.v);
        return "erased";
    }
    if (visitor.member || visitor.optedOut || looksAutomated(visitor, now)) return "ignored";

    if (hit.k === "leave") {
        await store.setDuration(hit.v, hit.n, Math.min(hit.ms, MAX_PAGE_DURATION_MS));
        return "stored";
    }

    const path = normalisePath(hit.p);
    if (!path) return "ignored";
    const existing = await store.findVisit(hit.v);

    if (!existing) {
        // A visit begins with its first page; a later page of an unknown visit (one begun before
        // the browser had this script, or erased) is not enough to describe it
        if (hit.n !== 1 || isServerTimezone(hit.tz)) return "ignored";
        const ua = visitor.userAgent ?? "";
        const campaign = {source: hit.us, medium: hit.um, campaign: hit.uc, ads: hit.ads};
        const host = hit.r ? hit.r.toLowerCase().replace(/^www\./, "") : null;
        await store.createVisit({
            id: hit.v,
            startedAt: now,
            lastAt: now,
            entryPath: path,
            source: sourceOf(host, campaign),
            referrerHost: host,
            utmSource: hit.us?.toLowerCase() || null,
            utmMedium: hit.um?.toLowerCase() || null,
            utmCampaign: hit.uc?.toLowerCase() || null,
            device: deviceOf(ua, visitor.mobileHint),
            browser: browserOf(ua),
            os: osOf(ua),
            region: regionOfTimezone(hit.tz),
            language: languageOf(hit.l),
        }, {path, at: now});
        return "stored";
    }

    if (now.getTime() - existing.lastAt.getTime() > VISIT_CLOSED_AFTER_MS) return "ignored";
    if (hit.n === 1) return "ignored";
    await store.addPage(hit.v, {position: hit.n, path, at: now});
    return "stored";
}
