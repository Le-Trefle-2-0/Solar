/**
 * The administrative validation ("adhésion") asked of an invited volunteer: identity details, ID card
 * and criminal record, sent at first sign-in and reviewed by an account manager. It can be left out
 * at invitation for volunteers whose adhésion is already complete elsewhere (the former platform):
 * their account starts validated. Renewals can still be requested later, as for anyone.
 */

export function membershipFields(requested: boolean, now = new Date()) {
    if (requested) return {};
    return {
        documentsStatus: "validated",
        idCardStatus: "validated",
        casierStatus: "validated",
        documentsValidatedAt: now,
    };
}

/**
 * A phone number as a volunteer types it ("06.12.34.56.78", "+33 6 12 34 56 78"), tidied for the
 * admins: a French number in pairs, any other with its country code and no separators. null when it
 * cannot be a phone number.
 */
export function normalizePhoneNumber(input: string): string | null {
    const trimmed = input.trim();
    if (!/^\+?[\d\s.\-()]+$/.test(trimmed)) return null;
    const digits = trimmed.replace(/\D/g, "");
    if (trimmed.startsWith("+")) {
        // E.164: at most 15 digits, the country code included
        if (digits.length < 8 || digits.length > 15) return null;
        if (digits.startsWith("33") && digits.length === 11) return `+33 ${digits[2]} ${digits.slice(3).replace(/(\d\d)(?=\d)/g, "$1 ")}`;
        return `+${digits}`;
    }
    if (digits.length === 10 && digits.startsWith("0")) return digits.replace(/(\d\d)(?=\d)/g, "$1 ");
    return null;
}

/** What a membership file holds, with the labels shown when something is missing. */
export const MEMBERSHIP_FIELDS = {
    firstName: "le prénom",
    lastName: "le nom",
    birthDate: "la date de naissance",
    phoneNumber: "le numéro de téléphone",
    addressNumber: "le numéro de la rue",
    addressStreet: "la rue",
    addressPostalCode: "le code postal",
    addressCity: "la ville",
} as const;

export type MembershipField = keyof typeof MEMBERSHIP_FIELDS;

export interface MembershipProfile extends Partial<Record<MembershipField, string | Date | null | undefined>> {
    idCardStatus?: string | null;
    idCardFileId?: string | null;
    casierStatus?: string | null;
    casierFileId?: string | null;
}

/**
 * A document still to send: never validated, refused, or reset for a renewal. One already sent and
 * waiting for review, or validated (also without a file, for an adhésion completed elsewhere), is not.
 */
export function documentNeeded(status: string | null | undefined, fileId: string | null | undefined): boolean {
    if (status === "validated") return false;
    if (status === "submitted") return !fileId;
    return true;
}

/**
 * What is still missing for a file to be sent, as labels: the profile as it will be once saved
 * (what was already there and what this sending adds), and the documents sent with it. Empty when
 * the file is complete: nothing may be marked as sent before.
 */
export function missingMembershipItems(profile: MembershipProfile, sent: {idCard?: boolean; casier?: boolean} = {}): string[] {
    const missing: string[] = (Object.keys(MEMBERSHIP_FIELDS) as MembershipField[])
        .filter(field => {
            const value = profile[field];
            return value instanceof Date ? isNaN(value.getTime()) : !String(value ?? "").trim();
        })
        .map(field => MEMBERSHIP_FIELDS[field]);
    if (!sent.idCard && documentNeeded(profile.idCardStatus, profile.idCardFileId)) missing.push("la pièce d'identité");
    if (!sent.casier && documentNeeded(profile.casierStatus, profile.casierFileId)) missing.push("l'extrait de casier judiciaire");
    return missing;
}

/** "la ville et la pièce d'identité": the missing items in one sentence. */
export function listMissing(items: string[]): string {
    return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} et ${items[items.length - 1]}`;
}
