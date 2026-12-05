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
