"use server";

import {headers} from "next/headers";
import {z} from "zod";
import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {canLinkFile, isFileId} from "@/lib/security/fileAccess";
import {clientAddressFromForwarded} from "@/lib/security/clientAddress";
import {pendingAgreements} from "@/lib/agreements";
import {VOLUNTEER_PRIVACY_VERSION} from "@/lib/volunteer-privacy";
import {sendSignatureCopy} from "@/lib/signature-receipt";

/**
 * The documents every volunteer signs (the association's statutes, its internal rules…), and
 * the signatures. Account managers upload them as PDFs on the Bénévoles page; a new version of a
 * document (same title) replaces the old one and asks everyone to sign again. Volunteers sign
 * them, with the volunteers' privacy notice, when they register, then at each change.
 */

const signSchema = z.object({
    documentIds: z.array(z.string().min(1).max(64)).max(20),
    privacyVersion: z.string().max(32).nullable(),
    signatureName: z.string().trim().min(3).max(160),
}).strict();

/** The signed-in volunteer signs what was shown to them. Everything pending must be signed at once. */
export async function signAgreementsAction(input: z.input<typeof signSchema>) {
    const access = await getAccess();
    if (!access) return {error: "Unauthorized"};
    const parsed = signSchema.safeParse(input);
    if (!parsed.success) return {error: "Saisissez votre nom complet pour signer."};

    const pending = await pendingAgreements(access.userId);
    const ids = new Set(parsed.data.documentIds);
    // Signing what is pending now, all of it: a document added meanwhile is shown again
    if (pending.documents.some(d => !ids.has(d.id))) return {error: "Un document a changé : rechargez la page."};
    if (pending.privacyVersion && parsed.data.privacyVersion !== pending.privacyVersion) return {error: "La notice a changé : rechargez la page."};

    const h = await headers();
    // The address the trusted proxy saw, as everywhere else (lib/security/clientAddress)
    const ip = clientAddressFromForwarded(h.get("x-forwarded-for"))?.slice(0, 64) ?? null;
    const userAgent = (h.get("user-agent") ?? "").slice(0, 255) || null;
    const signedAt = new Date();
    const proof = {userId: access.userId, signatureName: parsed.data.signatureName, ip, userAgent, acceptedAt: signedAt};
    await prisma.$transaction([
        ...pending.documents.map(d => prisma.documentAcceptance.create({data: {...proof, documentId: d.id}})),
        ...(pending.privacyVersion ? [prisma.documentAcceptance.create({data: {...proof, privacyVersion: pending.privacyVersion}})] : []),
    ]);
    // A copy for the volunteer, to keep; the signature stands even if the e-mail fails
    await sendSignatureCopy({
        userId: access.userId,
        signatureName: parsed.data.signatureName,
        signedAt,
        documents: pending.documents,
        privacyVersion: pending.privacyVersion,
    }).catch(e => console.error("[signatures] copy e-mail failed:", e));
    return {success: true};
}

async function manager() {
    const access = await getAccess();
    return access && can(access.permissions, "management.manage_accounts") ? access : null;
}

/** The documents in force and the privacy notice, with how many volunteers signed each (for account managers). */
export async function listMemberDocumentsAction() {
    if (!await manager()) return {error: "Unauthorized"};
    const [documents, privacyAccepted] = await Promise.all([
        prisma.memberDocument.findMany({
            where: {active: true},
            orderBy: {createdAt: "asc"},
            select: {id: true, title: true, version: true, fileId: true, createdAt: true, _count: {select: {acceptances: true}}},
        }),
        prisma.documentAcceptance.count({where: {privacyVersion: VOLUNTEER_PRIVACY_VERSION}}),
    ]);
    return {
        success: true,
        privacy: {version: VOLUNTEER_PRIVACY_VERSION, accepted: privacyAccepted},
        documents: documents.map(d => ({id: d.id, title: d.title, version: d.version, fileId: d.fileId, createdAt: d.createdAt.getTime(), signed: d._count.acceptances})),
    };
}

const addSchema = z.object({title: z.string().trim().min(2).max(160), fileId: z.string()}).strict();

/** A PDF the manager just uploaded becomes a document to sign; same title as one in force: its new version. */
export async function addMemberDocumentAction(input: z.input<typeof addSchema>) {
    const access = await manager();
    if (!access) return {error: "Unauthorized"};
    const parsed = addSchema.safeParse(input);
    if (!parsed.success || !isFileId(parsed.data.fileId)) return {error: "Invalid data"};
    const file = await prisma.file.findUnique({where: {id: parsed.data.fileId}, select: {uploadedById: true, mime: true}});
    if (!canLinkFile(access.userId, file)) return {error: "Fichier introuvable."};
    if (file!.mime !== "application/pdf") return {error: "Le document doit être un PDF."};

    const previous = await prisma.memberDocument.findFirst({where: {active: true, title: parsed.data.title}, select: {id: true, version: true}});
    const [, created] = await prisma.$transaction([
        prisma.memberDocument.updateMany({where: {id: previous?.id ?? "__none"}, data: {active: false}}),
        prisma.memberDocument.create({
            data: {title: parsed.data.title, fileId: parsed.data.fileId, version: (previous?.version ?? 0) + 1, createdById: access.userId},
            select: {id: true, version: true},
        }),
    ]);
    return {success: true, id: created.id, version: created.version, replaced: !!previous};
}

/** No longer to sign (the signatures already given are kept, as proof). */
export async function retireMemberDocumentAction(id: string) {
    if (!await manager()) return {error: "Unauthorized"};
    if (typeof id !== "string" || !id) return {error: "Invalid data"};
    const res = await prisma.memberDocument.updateMany({where: {id, active: true}, data: {active: false}});
    return res.count ? {success: true} : {error: "Document introuvable."};
}
