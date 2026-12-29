/**
 * Volunteers invited who have not signed in yet: where each stands, for the Bénévoles page. The
 * e-mails a day before a link expires, then once it has, are the API's
 * (apps/api/src/lib/invitationNotices.ts).
 */

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export type Delivery = "sending" | "sent" | "delivered" | "bounced";

/** The latest invitation sent (VolunteerInvitation), dates in ms */
export interface InvitationInfo {
    sentAt: number;
    expiresAt: number;
    sentCount: number;
    openedAt: number | null;
    reminderSentAt: number | null;
    expiredNoticeSentAt: number | null;
    sendError: string | null;
    delivery: Delivery;
}

/** An account nobody has signed in to yet */
export interface NeverSignedIn {
    /** A password was chosen, or Discord linked */
    hasAccess: boolean;
    /** null: invited before invitations were followed (before 1.2.0), with a link of one hour */
    invitation: InvitationInfo | null;
}

/** Those who need the most help first */
export const INVITATION_STATES = [
    {value: "failed", label: "E-mail non reçu"},
    {value: "expired", label: "Lien expiré"},
    {value: "expiring", label: "Expire bientôt"},
    {value: "unknown", label: "À relancer"},
    {value: "ready", label: "Mot de passe choisi"},
    {value: "pending", label: "En attente"},
] as const;
export type InvitationState = typeof INVITATION_STATES[number]["value"];

export function invitationState({hasAccess, invitation}: NeverSignedIn, now: number): InvitationState {
    if (hasAccess) return "ready";
    if (!invitation) return "unknown";
    if (invitation.expiresAt <= now) return "expired";
    if (invitation.sendError) return "failed";
    return invitation.expiresAt - now <= DAY ? "expiring" : "pending";
}

/**
 * How far they got. No « e-mail ouvert » : knowing it takes a tracking pixel, which the CNIL allows
 * with prior consent only (recommendation of 12 March 2026), and nobody invited has given it. The
 * link opened shows it as well.
 */
export const INVITATION_STEPS = ["Envoi en cours", "Envoyé", "Reçu", "Lien ouvert", "Mot de passe choisi"] as const;

/** The latest step reached, in INVITATION_STEPS */
export function invitationStep(hasAccess: boolean, invitation: InvitationInfo): number {
    if (hasAccess) return 4;
    if (invitation.openedAt) return 3;
    return invitation.delivery === "delivered" ? 2 : invitation.delivery === "sending" ? 0 : 1;
}

/**
 * Up to 1.0.5, an account was created with a random password nobody knew, in the same instant as
 * the account. It must not pass for one its owner chose, which takes an e-mail and longer.
 */
export function isUnknownPassword(account: {providerId: string; updatedAt: Date}, userCreatedAt: Date): boolean {
    return account.providerId === "credential" && account.updatedAt.getTime() - userCreatedAt.getTime() < 5000;
}

/** "12 j 4 h", "5 h 20 min", "8 min" */
export function duration(ms: number): string {
    const minutes = Math.max(1, Math.floor(ms / 60_000));
    const days = Math.floor(minutes / 1440), hours = Math.floor((minutes % 1440) / 60), rest = minutes % 60;
    if (days) return hours ? `${days} j ${hours} h` : `${days} j`;
    if (hours) return rest ? `${hours} h ${rest} min` : `${hours} h`;
    return `${rest} min`;
}

/** What is known, and what to do about it, for whoever helps the volunteer */
export function invitationAdvice(who: NeverSignedIn, now: number): string {
    const opened = !!who.invitation?.openedAt;
    switch (invitationState(who, now)) {
        case "failed":
            return "Le dernier e-mail n'est pas arrivé : vérifiez l'adresse, puis renvoyez l'invitation.";
        case "expired":
            return opened
                ? "A ouvert le lien sans aller au bout : proposez votre aide et renvoyez l'invitation."
                : "N'a jamais ouvert le lien : vérifiez l'adresse et les courriers indésirables, puis renvoyez l'invitation.";
        case "expiring":
        case "pending":
            return opened
                ? "A ouvert le lien, mais n'a pas encore choisi son mot de passe."
                : who.invitation?.delivery === "delivered"
                    ? "E-mail bien reçu, lien pas encore ouvert : il est peut-être dans les courriers indésirables."
                    : "N'a pas encore ouvert le lien.";
        case "ready":
            return "N'a plus qu'à se connecter, ou à passer par « Mot de passe oublié ».";
        case "unknown":
            return "Invitation envoyée avant le suivi, avec un lien d'une heure : renvoyez-la, le nouveau lien dure 14 jours.";
    }
}
