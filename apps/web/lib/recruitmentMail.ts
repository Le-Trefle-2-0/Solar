import {renderEmailTemplate} from "@/lib/email-template";
import {emailSubject, escapeHtml} from "@/lib/security/escape";
import {applicationLink} from "@/lib/security/applicationLink";

/*
 * The e-mails of a recruitment, for server code only (never a "use server" file). Sent from
 * Solar's address; failures are logged and returned, never thrown: what was saved stays saved.
 */

const FROM = "Le Trèfle 2.0 <noreply@solar.letrefle.org>";
export const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || "https://letrefle.org").replace(/\/$/, "");
export const applicationFileUrl = (id: string) => `${appUrl()}/app/recruitments/candidatures/${id}`;
export const privateLink = (id: string) => applicationLink(appUrl(), id);

const button = (href: string, label: string) => `
    <div style="text-align: center; margin: 28px 0;">
        <a href="${href}" style="background-color: #3b7037; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: bold;">${label}</a>
    </div>`;

export interface Attachment {
    filename: string;
    content: string;
    contentType?: string;
}

async function send(message: {to: string; subject: string; html: string; replyTo?: string | null; attachments?: Attachment[]}): Promise<boolean> {
    try {
        const {getResendClient} = await import("@/lib/resend");
        const {error} = await getResendClient().emails.send({
            from: FROM,
            to: message.to,
            ...(message.replyTo ? {replyTo: message.replyTo} : {}),
            subject: emailSubject(message.subject),
            html: message.html,
            ...(message.attachments?.length ? {
                attachments: message.attachments.map(a => ({filename: a.filename, content: Buffer.from(a.content).toString("base64"), contentType: a.contentType})),
            } : {}),
        });
        if (error) {
            console.error("[recruitments] e-mail not sent:", error);
            return false;
        }
        return true;
    } catch (err) {
        console.error("[recruitments] e-mail not sent:", err);
        return false;
    }
}

/** To the person: a text (theirs to read, shown as typed) and the way to their private link. */
export function mailApplicant(to: string, applicationId: string, subject: string, title: string, paragraphs: string,
                              options: {replyTo?: string | null; attachments?: Attachment[]} = {}) {
    const {html} = renderEmailTemplate({
        title: escapeHtml(title),
        content: `${paragraphs}${button(privateLink(applicationId), "Suivre ma candidature")}
            <p style="font-size: 13px; color: #666;">Pour nous répondre, utilisez ce lien : votre réponse arrive directement à l'équipe de recrutement.
            Ce lien vous est personnel, ne le partagez pas.</p>`,
        footer: "Vous recevez cet e-mail parce que vous avez candidaté sur letrefle.org.",
    });
    return send({to, subject, html, ...options});
}

/** A recruiter's message, as typed: line breaks kept, nothing interpreted. */
export const messageHtml = (text: string) =>
    `<div style="white-space: normal;">${escapeHtml(text, {lineBreaks: true})}</div>`;

/** To the recruitment's inbox: what happened, and the application in Solar (never its answers). */
export function mailRecruitment(to: string | null, applicationId: string, subject: string, sentence: string, replyTo?: string | null) {
    const {html} = renderEmailTemplate({
        title: escapeHtml(subject),
        content: `<p>${sentence}</p>${button(applicationFileUrl(applicationId), "Ouvrir la candidature")}`,
        footer: "Les candidatures se lisent et se traitent dans Solar, par les recruteurs du recrutement.",
    });
    return send({to: to || "contact@letrefle.org", subject, html, replyTo});
}
