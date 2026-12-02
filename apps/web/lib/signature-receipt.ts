import prisma from "@/lib/prisma";
import {getResendClient} from "@/lib/resend";
import {renderEmailTemplate} from "@/lib/email-template";
import {escapeHtml} from "@/lib/security/escape";
import {storageFetch} from "@/lib/storageClient";

/**
 * After signing (app/actions/member-documents.ts): a copy for the volunteer, to keep. What they
 * signed, when and under which name, with each document's PDF attached (the privacy notice as a
 * link: it is a page of the site). Never callable from a browser.
 */

/** Attachments beyond this, together, are given as a link to sign in and read instead. */
const MAX_ATTACHMENTS_BYTES = 20 * 1024 * 1024;

export type SignedCopy = {
    userId: string;
    signatureName: string;
    signedAt: Date;
    documents: {title: string; version: number; fileId: string}[];
    privacyVersion: string | null;
};

function pdfName(title: string, version: number) {
    const base = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100) || "Document";
    return `${base}${version > 1 ? ` (v${version})` : ""}.pdf`;
}

async function downloadPdf(fileId: string): Promise<Buffer | null> {
    try {
        const res = await storageFetch(`/v1/files/${encodeURIComponent(fileId)}`);
        if (!res.ok) return null;
        return Buffer.from(await res.arrayBuffer());
    } catch {
        return null;
    }
}

export async function sendSignatureCopy(copy: SignedCopy): Promise<void> {
    const user = await prisma.user.findUnique({where: {id: copy.userId}, select: {email: true, name: true}});
    if (!user?.email || user.email.endsWith(".invalid")) return;

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://solar.letrefle.org").replace(/\/$/, "");
    const when = copy.signedAt.toLocaleString("fr-FR", {dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris"});

    // The PDFs, as long as they stay reasonably small together
    const attachments: {filename: string; content: Buffer}[] = [];
    const notAttached: string[] = [];
    let total = 0;
    for (const d of copy.documents) {
        const pdf = await downloadPdf(d.fileId);
        if (pdf && total + pdf.length <= MAX_ATTACHMENTS_BYTES) {
            attachments.push({filename: pdfName(d.title, d.version), content: pdf});
            total += pdf.length;
        } else {
            notAttached.push(d.title);
        }
    }

    const items = [
        ...copy.documents.map(d => `<li><strong>${escapeHtml(d.title)}</strong>${d.version > 1 ? ` (version ${d.version})` : ""}</li>`),
        ...(copy.privacyVersion ? [`<li><strong><a href="${appUrl}/confidentialite/benevoles">Notice de confidentialité des bénévoles</a></strong> (version du ${escapeHtml(new Date(`${copy.privacyVersion}T12:00:00`).toLocaleDateString("fr-FR"))})</li>`] : []),
    ];
    if (!items.length) return;

    const {html} = renderEmailTemplate({
        title: "Copie de vos documents signés",
        content: `
            <p>Bonjour ${escapeHtml(user.name || "")},</p>
            <p>Voici, pour vos archives, une copie de ce que vous venez de signer sur Solar :</p>
            <ul>${items.join("")}</ul>
            <p>Signé le ${escapeHtml(when)} sous le nom « ${escapeHtml(copy.signatureName)} ».</p>
            ${attachments.length ? `<p>${attachments.length > 1 ? "Les documents sont joints" : "Le document est joint"} à cet e-mail.</p>` : ""}
            ${notAttached.length ? `<p>Trop lourds pour être joints : ${notAttached.map(t => escapeHtml(t)).join(", ")}. Vous pouvez demander une copie à l'équipe de l'association.</p>` : ""}
            <p>Conservez cet e-mail : il vous servira de justificatif.</p>
        `,
    });

    const {error} = await getResendClient().emails.send({
        from: "Le Trèfle 2.0 <noreply@solar.letrefle.org>",
        to: user.email,
        subject: "Le Trèfle 2.0 - Copie de vos documents signés",
        html,
        attachments,
    });
    if (error) console.error("[signatures] copy e-mail not sent:", error);
}
