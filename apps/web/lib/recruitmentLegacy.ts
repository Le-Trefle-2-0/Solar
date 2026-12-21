import {renderEmailTemplate} from "@/lib/email-template";
import {emailSubject, escapeDiscord, escapeHtml} from "@/lib/security/escape";

/*
 * Applications sent the way they were before Solar kept them (workflow "email",
 * lib/recruitmentWorkflow.ts): every answer e-mailed to the recruitment's address, and posted on
 * its Discord webhook. Server code only.
 */

/** At most this many Discord messages per application. */
const MAX_DISCORD_MESSAGES = 6;

type Answer = {label: string; value: string};

/** The e-mail to the recruitment's inbox, with every answer; replying goes to the person. Throws nothing; false when not sent. */
export async function mailApplicationAnswers(recruitment: {title: string; contactEmail: string | null},
                                             answers: Answer[], applicant: {name: string; email: string | null}): Promise<boolean> {
    const fieldsHtml = answers
        .map(({label, value}) => `<p><strong>${escapeHtml(label)} :</strong> ${escapeHtml(value || "Non renseigné", {lineBreaks: true})}</p>`)
        .join("");
    const {html} = renderEmailTemplate({
        title: `Nouvelle candidature : ${escapeHtml(recruitment.title)}`,
        content: `<div style="margin-bottom: 20px;">${fieldsHtml}</div>`,
        footer: `Candidature envoyée le ${new Date().toLocaleString("fr-FR", {timeZone: "Europe/Paris"})}`,
    });
    try {
        const {getResendClient} = await import("@/lib/resend");
        const {error} = await getResendClient().emails.send({
            from: "Le Trèfle 2.0 <noreply@solar.letrefle.org>",
            to: recruitment.contactEmail || "contact@letrefle.org",
            replyTo: applicant.email || "noreply@solar.letrefle.org",
            subject: emailSubject(`[Recrutement] ${recruitment.title} - ${applicant.name}`),
            html,
        });
        if (error) {
            console.error("[recruitments] application e-mail not sent:", error);
            return false;
        }
        return true;
    } catch (err) {
        console.error("[recruitments] application e-mail not sent:", err);
        return false;
    }
}

/**
 * Posts an application to the recruitment's Discord webhook: answers shown as typed (no
 * formatting, link or mention), split over a bounded number of messages (#265).
 */
export async function postApplicationAnswersToDiscord(webhook: string, title: string, answers: Answer[]) {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://letrefle.org";
    const fields: {name: string; value: string; inline: boolean}[] = [];
    for (const {label, value} of answers) {
        const text = escapeDiscord(value || "Non renseigné");
        const name = escapeDiscord(label).slice(0, 200);
        // Discord: 1024 characters per field value
        for (let i = 0, part = 1; i < text.length; i += 1000, part++) {
            fields.push({name: part === 1 ? name : `${name} (suite ${part})`, value: text.slice(i, i + 1000), inline: false});
        }
    }

    const messages: typeof fields[] = [];
    let current: typeof fields = [];
    let length = 0;
    for (const field of fields) {
        const size = field.name.length + field.value.length;
        if (current.length >= 15 || length + size > 5000) {
            messages.push(current);
            current = [];
            length = 0;
        }
        current.push(field);
        length += size;
    }
    if (current.length) messages.push(current);

    const safeTitle = escapeDiscord(title).slice(0, 200);
    for (const [index, chunk] of messages.slice(0, MAX_DISCORD_MESSAGES).entries()) {
        const first = index === 0;
        const response = await fetch(webhook, {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                username: "Recrutement - Le Trèfle",
                avatar_url: `${appUrl}/Logomark1024_marges.png`,
                // Never ping anyone, whatever the text says
                allowed_mentions: {parse: []},
                embeds: [{
                    title: first ? `Nouvelle candidature : ${safeTitle}` : `Suite candidature : ${safeTitle}`,
                    color: 0x5865F2,
                    fields: chunk,
                    footer: first ? {text: `Candidature envoyée le ${new Date().toLocaleString("fr-FR", {timeZone: "Europe/Paris"})}`} : undefined,
                    timestamp: first ? new Date().toISOString() : undefined,
                }],
            }),
        });
        if (!response.ok) console.error(`Discord webhook error (${response.status}):`, await response.text());
        // Small delay to avoid rate limits
        await new Promise(resolve => setTimeout(resolve, 500));
    }
    if (messages.length > MAX_DISCORD_MESSAGES) {
        console.warn(`[recruitments] application cut on Discord after ${MAX_DISCORD_MESSAGES} messages; the e-mail has it all`);
    }
}
