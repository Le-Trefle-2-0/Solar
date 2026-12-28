import prisma from "../prisma";

/**
 * Identity documents are kept only until they are checked: a document an account manager validates
 * is deleted at once (approveDocuments), only its « validated » status and the date stay. A replaced,
 * renewed or removed document is deleted too (#272), and so are uploads never attached to a profile
 * (left after an abandoned submission) once they are a day old.
 */

export const ORPHAN_UPLOAD_AGE_MS = 24 * 60 * 60 * 1000;

/** Pure part: which of these uploads may go. */
export function documentsToDelete(
    uploads: { id: string; createdAt: Date }[],
    current: Set<string>,
    released: Set<string>,
    now = Date.now(),
): string[] {
    return uploads
        .filter(f => !current.has(f.id) && (released.has(f.id) || now - f.createdAt.getTime() > ORPHAN_UPLOAD_AGE_MS))
        .map(f => f.id);
}

/**
 * Deletes the documents of these users that are no longer attached: `released` are the ids
 * that were attached until now (replaced or reset), deleted whatever their age.
 */
export async function purgeDocuments(userIds: string[], released: (string | null | undefined)[] = []) {
    if (userIds.length === 0) return 0;
    const [uploads, attached, memberDocuments] = await Promise.all([
        prisma.file.findMany({where: {uploadedById: {in: userIds}}, select: {id: true, createdAt: true}}),
        prisma.user.findMany({where: {id: {in: userIds}}, select: {idCardFileId: true, casierFileId: true}}),
        // The PDFs volunteers sign (statutes, internal rules) belong to the association, not to who uploaded them
        prisma.memberDocument.findMany({select: {fileId: true}}),
    ]);
    const current = new Set([
        ...attached.flatMap(u => [u.idCardFileId, u.casierFileId]).filter((id): id is string => !!id),
        ...memberDocuments.map(d => d.fileId),
    ]);
    const ids = documentsToDelete(uploads, current, new Set(released.filter((id): id is string => !!id)));
    if (ids.length === 0) return 0;
    return (await prisma.file.deleteMany({where: {id: {in: ids}}})).count;
}

/** The fields that hold a volunteer's documents */
export const DOCUMENT_FIELDS = {
    idCard: {file: "idCardFileId", status: "idCardStatus", reason: "idCardRejectReason"},
    casier: {file: "casierFileId", status: "casierStatus", reason: "casierRejectReason"},
} as const;
export type DocumentKind = keyof typeof DOCUMENT_FIELDS;

interface DocumentsState {
    idCardFileId: string | null;
    idCardStatus: string | null;
    casierFileId: string | null;
    casierStatus: string | null;
}

/**
 * Pure part of a validation: what is written on the volunteer's profile, and the files to delete.
 * A file sent for both documents stays until the second one is validated.
 */
export function approval(user: DocumentsState, kinds: DocumentKind[], now = new Date()) {
    const data: Record<string, string | Date | null> = {};
    for (const kind of kinds) {
        const fields = DOCUMENT_FIELDS[kind];
        data[fields.status] = "validated";
        data[fields.reason] = null;
        data[fields.file] = null;
    }
    const after = {...user, ...data} as DocumentsState;
    const complete = after.idCardStatus === "validated" && after.casierStatus === "validated";
    if (complete) {
        data.documentsStatus = "validated";
        data.documentsValidatedAt = now;
    }
    const kept = new Set([after.idCardFileId, after.casierFileId]);
    const released = [...new Set(kinds.map(kind => user[DOCUMENT_FIELDS[kind].file]))]
        .filter((id): id is string => !!id && !kept.has(id));
    return {data, released, complete};
}

/**
 * Validates documents and deletes their files, together or not at all: a document is never both
 * validated and kept. `user` is the profile the reviewer's decision was checked against: null, and
 * nothing done, if a document was sent or decided meanwhile (#254).
 */
export async function approveDocuments(userId: string, user: DocumentsState, kinds: DocumentKind[]) {
    const {data, released, complete} = approval(user, kinds);
    return prisma.$transaction(async tx => {
        const {count} = await tx.user.updateMany({
            where: {
                id: userId,
                idCardFileId: user.idCardFileId, idCardStatus: user.idCardStatus,
                casierFileId: user.casierFileId, casierStatus: user.casierStatus,
            },
            data,
        });
        if (count === 0) return null;
        if (released.length > 0) await tx.file.deleteMany({where: {id: {in: released}}});
        return {complete};
    });
}
