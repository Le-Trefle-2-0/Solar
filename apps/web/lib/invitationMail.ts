import {auth} from "@/lib/auth";
import prisma from "@/lib/prisma";
import {getResendClient} from "@/lib/resend";
import {renderEmailTemplate} from "@/lib/email-template";
import {escapeHtml} from "@/lib/security/escape";
import {createInvitationLink, INVITATION_LINK_DAYS, RESET_LINK_PREFIX} from "@/lib/security/invitationLink";
import {type Delivery, type InvitationInfo, isUnknownPassword} from "@/lib/invitations";

type Row = {
    sentAt: Date; expiresAt: Date; sentCount: number; openedAt: Date | null;
    reminderSentAt: Date | null; expiredNoticeSentAt: Date | null; sendError: string | null; delivery: string;
};

export const toInvitationInfo = (row: Row): InvitationInfo => ({
    sentAt: row.sentAt.getTime(),
    expiresAt: row.expiresAt.getTime(),
    sentCount: row.sentCount,
    openedAt: row.openedAt?.getTime() ?? null,
    reminderSentAt: row.reminderSentAt?.getTime() ?? null,
    expiredNoticeSentAt: row.expiredNoticeSentAt?.getTime() ?? null,
    sendError: row.sendError,
    delivery: row.delivery as Delivery,
});

/** Left in place, the account would seem ready, and its reminders would not go */
async function dropUnknownPassword(userId: string) {
    const user = await prisma.user.findUnique({
        where: {id: userId}, select: {createdAt: true, accounts: {select: {id: true, providerId: true, updatedAt: true}}},
    });
    const unknown = user?.accounts.filter(a => isUnknownPassword(a, user.createdAt)) ?? [];
    // The date again: a password chosen meanwhile stays
    for (const {id, updatedAt} of unknown) await prisma.account.deleteMany({where: {id, updatedAt}});
}

/**
 * Sends the link to choose a first password, and remembers it (VolunteerInvitation). Not Better
 * Auth's requestPasswordReset: its links last an hour, too short for an invitation. Sent again, the
 * new link replaces the previous one. An e-mail that does not go is written down (sendError).
 *
 * `again`: they were invited before, and may still have the older e-mail.
 */
export async function sendInvitationLink(user: {id: string; name: string; email: string}, again = false): Promise<InvitationInfo> {
    if (again) await dropUnknownPassword(user.id);
    await prisma.verification.deleteMany({where: {value: user.id, identifier: {startsWith: RESET_LINK_PREFIX}}});
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const {url, expiresAt} = await createInvitationLink(await auth.$context, user.id, `${appUrl}/auth/reset-password`);
    const sentAt = new Date();
    const fresh = {sentAt, expiresAt, openedAt: null, reminderSentAt: null, expiredNoticeSentAt: null, sendError: null, emailId: null, delivery: "sending"};
    const row = await prisma.volunteerInvitation.upsert({
        where: {userId: user.id},
        create: {userId: user.id, ...fresh},
        update: {...fresh, sentCount: {increment: 1}},
    });

    const {html} = renderEmailTemplate({
        title: "Choisissez votre mot de passe",
        content: `
            <p>Bonjour ${escapeHtml(user.name)},</p>
            <p>Votre compte Le Trèfle 2.0 est prêt : il ne vous reste qu'à choisir votre mot de passe.</p>
            ${again ? "<p>Ce nouveau lien remplace celui des e-mails précédents, qui ne fonctionne plus.</p>" : ""}
            <div style="text-align: center; margin: 30px 0;">
                <a href="${url}" class="button" style="color: white !important;">Choisir mon mot de passe</a>
            </div>
            <p>Ce lien est valable pendant <strong>${INVITATION_LINK_DAYS} jours</strong>. Passé ce délai, vous pourrez en demander un nouveau avec « Mot de passe oublié » sur la page de connexion.</p>
        `,
        // Told from the first message: the privacy notice itself is only read once signed in
        footer: `Pour vous aider en cas de difficulté, nous gardons jusqu'à votre première connexion la date d'envoi de cet e-mail, sa bonne réception et l'ouverture de ce lien. Cet e-mail ne contient aucun pixel de suivi. <a href="${appUrl}/confidentialite/benevoles">Vos données</a>`,
    });
    let sendError: string | null = null;
    let emailId: string | null = null;
    try {
        const {data, error} = await getResendClient().emails.send({
            from: "Le Trèfle 2.0 <noreply@solar.letrefle.org>",
            to: user.email,
            subject: "Le Trèfle 2.0 - Choisissez votre mot de passe",
            html,
        });
        if (error) sendError = error.message || "refusé";
        else emailId = data?.id ?? null;
    } catch (e) {
        sendError = (e as Error).message || "échec";
    }
    if (sendError) {
        console.error("[invitation] link not sent:", sendError);
        sendError = sendError.slice(0, 300);
    }
    const delivery = sendError ? "sending" : "sent";
    await prisma.volunteerInvitation.update({where: {userId: user.id}, data: {sendError, emailId, delivery}});
    return toInvitationInfo({...row, sendError, delivery});
}
