import {addDays, differenceInDays} from "date-fns";

/** Days a volunteer has to send their documents again once a renewal is asked */
export const RENEWAL_DAYS = 14;

export interface DocumentGate {
    /** The administrative file must be (re)sent */
    show: boolean;
    /** The yearly renewal, not the first sending nor a refusal */
    isRenewal: boolean;
    /** Until when a renewal may wait */
    deadline: Date | null;
    /** The volunteer may put it off for now */
    dismissible: boolean;
}

/**
 * When the administrative file (identity, ID card, criminal record) is asked, on the website (the
 * dialog of app/app/layout.tsx) and in the mobile app. `maySkip`: account managers, who must never
 * be kept away from the settings (2FA) by their own reminder.
 */
export function documentGate(
    user: {documentsStatus?: string | null; documentsRenewalAt?: Date | string | null},
    maySkip: boolean,
    now = new Date(),
): DocumentGate {
    const gate: DocumentGate = {show: false, isRenewal: false, deadline: null, dismissible: false};
    if (user.documentsStatus !== "missing" && user.documentsStatus !== "rejected") return gate;
    gate.show = true;
    if (!user.documentsRenewalAt || user.documentsStatus === "rejected") {
        // Initial activation or refused
        gate.dismissible = maySkip;
    } else {
        // Yearly renewal: a fortnight to send them again
        const asked = new Date(user.documentsRenewalAt);
        gate.isRenewal = true;
        gate.deadline = addDays(asked, RENEWAL_DAYS);
        gate.dismissible = maySkip || differenceInDays(now, asked) < RENEWAL_DAYS;
    }
    // Account managers must always be able to put it off
    if (maySkip) gate.dismissible = true;
    return gate;
}
