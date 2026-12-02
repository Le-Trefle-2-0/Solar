import prisma from "@/lib/prisma";
import {VOLUNTEER_PRIVACY_VERSION} from "@/lib/volunteer-privacy";

/** What volunteers still have to sign (app/actions/member-documents.ts): never callable from a browser. */

export type PendingAgreements = {
    documents: {id: string; title: string; version: number; fileId: string}[];
    /** The privacy notice's version still to accept, or null */
    privacyVersion: string | null;
};

/** What this volunteer has still to sign (nothing: both empty). */
export async function pendingAgreements(userId: string): Promise<PendingAgreements> {
    const [documents, signed, privacy] = await Promise.all([
        prisma.memberDocument.findMany({where: {active: true}, orderBy: {createdAt: "asc"}, select: {id: true, title: true, version: true, fileId: true}}),
        prisma.documentAcceptance.findMany({where: {userId, documentId: {not: null}}, select: {documentId: true}}),
        prisma.documentAcceptance.findFirst({where: {userId, privacyVersion: VOLUNTEER_PRIVACY_VERSION}, select: {id: true}}),
    ]);
    const done = new Set(signed.map(s => s.documentId));
    return {
        documents: documents.filter(d => !done.has(d.id)),
        privacyVersion: privacy ? null : VOLUNTEER_PRIVACY_VERSION,
    };
}
