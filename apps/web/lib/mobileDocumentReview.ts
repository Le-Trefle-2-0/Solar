import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";

/**
 * A volunteer's administrative file as the mobile app reviews it (app/api/mobile/admin/documents):
 * their identity and each document with its file.
 */
/**
 * The files waiting for review: sent, from accounts that still exist (a removed account is kept,
 * emptied, for the history of écoutes, and is not to be reviewed)
 */
export const WAITING_FOR_REVIEW = {
    documentsStatus: "submitted",
    NOT: {email: {endsWith: "@compte-supprime.invalid"}},
};

export const REVIEW_SELECT = {
    id: true, name: true, email: true, image: true, role: true,
    firstName: true, lastName: true, birthDate: true, phoneNumber: true,
    addressNumber: true, addressStreet: true, addressPostalCode: true, addressCity: true,
    documentsSentAt: true, documentsRenewalAt: true,
    idCardStatus: true, idCardFileId: true, idCardRejectReason: true,
    casierStatus: true, casierFileId: true, casierRejectReason: true,
} as const;

/** One volunteer, whatever the state of their file */
export const findReviewed = (id: string) => prisma.user.findUnique({where: {id}, select: REVIEW_SELECT});
type Reviewed = NonNullable<Awaited<ReturnType<typeof findReviewed>>>;

export const toReview = (u: Reviewed) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    image: u.image,
    role: u.role,
    firstName: u.firstName,
    lastName: u.lastName,
    birthDate: u.birthDate?.toISOString().slice(0, 10) ?? null,
    phoneNumber: u.phoneNumber,
    address: [[u.addressNumber, u.addressStreet].filter(Boolean).join(" "), [u.addressPostalCode, u.addressCity].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null,
    sentAt: u.documentsSentAt?.toISOString() ?? null,
    isRenewal: !!u.documentsRenewalAt,
    idCard: {status: u.idCardStatus ?? "missing", fileId: u.idCardFileId, rejectReason: u.idCardRejectReason},
    casier: {status: u.casierStatus ?? "missing", fileId: u.casierFileId, rejectReason: u.casierRejectReason},
});

/** Only account managers review files (management.manage_accounts, as on the website). */
export async function mayReviewDocuments(): Promise<boolean> {
    const access = await getAccess();
    return !!access && can(access.permissions, "management.manage_accounts");
}
