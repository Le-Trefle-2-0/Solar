import prisma from "@/lib/prisma";
import {getAccess} from "@/lib/userPermissions";
import {documentGate} from "@/lib/documentGate";
import {documentNeeded, MEMBERSHIP_FIELDS, type MembershipField} from "@/lib/membership";
import {pendingAgreements} from "@/lib/agreements";
import {json, mobileSession} from "@/lib/mobileRoute";

/**
 * The volunteer's administrative registration, for the mobile app (screens/registration): the
 * file to send (identity, ID card, criminal record), as the website's dialog asks it
 * (components/users/document-submission-dialog.tsx), then the documents to sign
 * (components/users/agreements-gate.tsx). Also answered when the API refuses the account
 * because of its documents: that is when the file is needed most.
 */
export async function GET(req: Request) {
    const session = await mobileSession(req);
    if (!session) return json({error: "unauthorized"}, 401);
    const user = await prisma.user.findUnique({
        where: {id: session.user.id},
        select: {
            firstName: true, lastName: true, birthDate: true, phoneNumber: true,
            addressNumber: true, addressStreet: true, addressPostalCode: true, addressCity: true,
            documentsStatus: true, documentsRenewalAt: true,
            idCardStatus: true, idCardFileId: true, idCardRejectReason: true,
            casierStatus: true, casierFileId: true, casierRejectReason: true,
        },
    });
    if (!user) return json({error: "unauthorized"}, 401);

    const access = await getAccess();
    const gate = documentGate(user, !!access?.managesAccounts);
    const profile = {
        firstName: user.firstName ?? "",
        lastName: user.lastName ?? "",
        birthDate: user.birthDate ? user.birthDate.toISOString().slice(0, 10) : "",
        phoneNumber: user.phoneNumber ?? "",
        addressNumber: user.addressNumber ?? "",
        addressStreet: user.addressStreet ?? "",
        addressPostalCode: user.addressPostalCode ?? "",
        addressCity: user.addressCity ?? "",
    } satisfies Record<MembershipField, string>;
    // After a refusal, the identity is asked again only if part of it is missing (as on the website)
    const profileComplete = (Object.keys(MEMBERSHIP_FIELDS) as MembershipField[]).every(field => !!profile[field]);
    // The documents to sign come once the account has access (the website shows them after the file)
    const agreements = access ? await pendingAgreements(access.userId) : null;
    const toSign = agreements && (agreements.documents.length > 0 || agreements.privacyVersion) ? agreements : null;

    return json({
        hasAccess: !!access,
        documents: {
            status: user.documentsStatus ?? "missing",
            show: gate.show,
            isRenewal: gate.isRenewal,
            deadline: gate.deadline?.toISOString() ?? null,
            dismissible: gate.dismissible,
            showIdentity: !profileComplete || user.documentsStatus !== "rejected",
            profile,
            idCard: {
                needed: documentNeeded(user.idCardStatus, user.idCardFileId),
                status: user.idCardStatus ?? "missing",
                rejectReason: user.idCardRejectReason ?? null,
            },
            casier: {
                needed: documentNeeded(user.casierStatus, user.casierFileId),
                status: user.casierStatus ?? "missing",
                rejectReason: user.casierRejectReason ?? null,
            },
        },
        agreements: toSign && {
            documents: toSign.documents.map(d => ({id: d.id, title: d.title, version: d.version, fileId: d.fileId})),
            privacyVersion: toSign.privacyVersion,
            privacyPath: "/confidentialite/benevoles",
        },
    });
}
