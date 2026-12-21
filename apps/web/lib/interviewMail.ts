import prisma from "@/lib/prisma";
import {escapeHtml} from "@/lib/security/escape";
import {interviewIcs, slotLabel} from "@/lib/interviews";
import {applicationFileUrl, mailApplicant, mailRecruitment, privateLink} from "@/lib/recruitmentMail";
import {applicantName} from "@/lib/recruitments";
import {cancelTeamsMeeting, createTeamsMeeting, usesTeams} from "@/lib/teams";

/*
 * The e-mails of an interview booked or cancelled, to the person and to each member who holds it
 * (or the recruitment's inbox when nobody does), each with the calendar invitation. With Teams
 * (lib/teams.ts), the meeting is created here at the booking and removed at the cancellation, and
 * its link replaces Solar's call in the e-mails. Server code only.
 */

/** What these e-mails need of an interview: select it with INTERVIEW_REF before deleting it. */
export const INTERVIEW_REF = {
    id: true, startsAt: true, durationMin: true, participants: {select: {userId: true}},
    teamsJoinUrl: true, teamsEventId: true, teamsOrganizer: true,
} as const;

type InterviewRef = {
    id: string; startsAt: Date; durationMin: number; participants: {userId: string}[];
    teamsJoinUrl: string | null; teamsEventId: string | null; teamsOrganizer: string | null;
};

/** `interview`: its id, or the interview itself when it is already gone (cancelled, moved). */
export async function mailInterview(interview: string | InterviewRef, applicationId: string, change: "booked" | "cancelled", reason?: string) {
    const found = typeof interview === "string"
        ? await prisma.recruitmentInterview.findUnique({where: {id: interview}, select: INTERVIEW_REF})
        : interview;
    const team = found?.participants.length
        ? await prisma.user.findMany({where: {id: {in: found.participants.map(p => p.userId)}}, select: {email: true}})
        : [];
    const application = await prisma.recruitmentApplication.findUnique({
        where: {id: applicationId},
        select: {id: true, firstName: true, lastName: true, email: true, recruitment: {select: {title: true, contactEmail: true}}},
    });
    if (!found || !application) return;
    const cancelled = change === "cancelled";
    const slot = cancelled ? found : await withTeamsMeeting(found, application.recruitment.title);
    if (cancelled) await cancelTeamsMeeting({eventId: found.teamsEventId, organizer: found.teamsOrganizer});
    const teams = cancelled ? null : slot.teamsJoinUrl;
    const when = slotLabel(slot);
    const title = application.recruitment.title;
    const name = applicantName(application);

    if (application.email) {
        const ics = teams
            ? interviewIcs(slot, `Entretien : ${title} (Le Trèfle 2.0)`,
                "Votre entretien avec l'équipe de recrutement du Trèfle 2.0, sur Microsoft Teams. Rejoignez la réunion avec ce lien :", teams, cancelled)
            : interviewIcs(slot, `Entretien : ${title} (Le Trèfle 2.0)`,
                "Votre entretien avec l'équipe de recrutement du Trèfle 2.0. Il se tient en appel dans Solar : rejoignez-le avec votre lien, 15 minutes avant au plus tôt.",
                privateLink(application.id), cancelled);
        await mailApplicant(application.email, application.id,
            cancelled ? `Entretien annulé : ${title}` : `Entretien confirmé : ${title}`,
            cancelled ? "Votre entretien est annulé" : "Votre entretien est confirmé",
            cancelled
                ? `<p>Bonjour ${escapeHtml(application.firstName)},</p><p>Votre entretien du <strong>${escapeHtml(when)}</strong> est annulé${reason ? ` : ${escapeHtml(reason)}` : ""}.</p>
                   <p>Vous pouvez choisir un autre moment avec votre lien, s'il en reste.</p>`
                : `<p>Bonjour ${escapeHtml(application.firstName)},</p><p>Votre entretien pour « ${escapeHtml(title)} » aura lieu le <strong>${escapeHtml(when)}</strong> (heure de Paris).</p>
                   ${teams ? teamsParagraph(teams) : `<p>Il se tient en appel dans Solar, depuis votre navigateur : ouvrez votre lien au moment de l'entretien, et autorisez le micro (la caméra, si vous le souhaitez).</p>`}
                   <p>Vous pouvez le déplacer ou l'annuler avec votre lien jusqu'à deux heures avant.</p>`,
            {replyTo: application.recruitment.contactEmail, attachments: [{filename: "entretien.ics", content: ics, contentType: "text/calendar; charset=utf-8"}]});
    }

    const ics = teams
        ? interviewIcs(slot, `Entretien : ${name} (${title})`, `Entretien de recrutement « ${title} », sur Microsoft Teams :`, teams, cancelled)
        : interviewIcs(slot, `Entretien : ${name} (${title})`, `Entretien de recrutement « ${title} », en appel dans Solar.`,
            applicationFileUrl(application.id), cancelled);
    const sentence = cancelled
        ? `L'entretien de <strong>${escapeHtml(name)}</strong> du ${escapeHtml(when)} est annulé${reason ? ` : ${escapeHtml(reason)}` : ""}.`
        : `<strong>${escapeHtml(name)}</strong> a réservé un entretien le <strong>${escapeHtml(when)}</strong> (« ${escapeHtml(title)} »). ${teams
            ? `Il se tient sur Microsoft Teams : <a href="${escapeHtml(teams)}">rejoindre la réunion</a>.`
            : "Il se tient en appel dans Solar, depuis sa candidature."}`;
    const emails = team.map(u => u.email).filter(Boolean);
    if (emails.length) {
        for (const to of emails) {
            await mailRecruitmentTo(to, application.id, cancelled ? `[Recrutement] Entretien annulé : ${name}` : `[Recrutement] Entretien : ${name}`, sentence, ics);
        }
    } else {
        await mailRecruitment(application.recruitment.contactEmail, application.id,
            cancelled ? `[Recrutement] Entretien annulé : ${name}` : `[Recrutement] Entretien : ${name}`, sentence);
    }
}

/** To one recruiter, with the invitation for their calendar. */
async function mailRecruitmentTo(to: string, applicationId: string, subject: string, sentence: string, ics: string) {
    const {renderEmailTemplate} = await import("@/lib/email-template");
    const {emailSubject} = await import("@/lib/security/escape");
    const {html} = renderEmailTemplate({
        title: escapeHtml(subject),
        content: `<p>${sentence}</p><p><a href="${applicationFileUrl(applicationId)}">Ouvrir la candidature dans Solar</a></p>`,
        footer: "Vous recevez cet e-mail parce que vous tenez cet entretien.",
    });
    try {
        const {getResendClient} = await import("@/lib/resend");
        const {error} = await getResendClient().emails.send({
            from: "Le Trèfle 2.0 <noreply@solar.letrefle.org>", to, subject: emailSubject(subject), html,
            attachments: [{filename: "entretien.ics", content: Buffer.from(ics).toString("base64"), contentType: "text/calendar; charset=utf-8"}],
        });
        if (error) console.error("[recruitments] interview e-mail not sent:", error);
    } catch (err) {
        console.error("[recruitments] interview e-mail not sent:", err);
    }
}

/** With Teams chosen, the booked interview gets its meeting (once); otherwise it stays in Solar's call. */
async function withTeamsMeeting(slot: InterviewRef, recruitment: string): Promise<InterviewRef> {
    if (slot.teamsJoinUrl) return slot;
    const organizer = await usesTeams();
    if (!organizer) return slot;
    const meeting = await createTeamsMeeting(organizer, slot, recruitment);
    if (!meeting) return slot;
    const saved = await prisma.recruitmentInterview.updateMany({
        where: {id: slot.id},
        data: {teamsJoinUrl: meeting.joinUrl, teamsEventId: meeting.eventId, teamsOrganizer: meeting.organizer},
    });
    // Cancelled meanwhile: the meeting goes too
    if (saved.count !== 1) {
        await cancelTeamsMeeting(meeting);
        return slot;
    }
    return {...slot, teamsJoinUrl: meeting.joinUrl, teamsEventId: meeting.eventId, teamsOrganizer: meeting.organizer};
}

/** The person's paragraph on joining the Teams meeting. */
function teamsParagraph(url: string) {
    return `<p>Il se tient sur <strong>Microsoft Teams</strong>. Au moment de l'entretien, rejoignez la réunion depuis votre navigateur ou l'application Teams ;
        pas besoin de compte Microsoft. Si vous patientez dans la salle d'attente, l'équipe vous y fera entrer.</p>
        <p style="margin:24px 0"><a href="${escapeHtml(url)}" style="background:#5b5fc7;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">Rejoindre la réunion Teams</a></p>`;
}
