import {Resend} from 'resend';
import {prisma} from '../prisma.js';
import {APP_URL} from '../env.js';
import {renderEmailTemplate} from './email-template.js';
import {hasPermission} from './roleAssignment.js';
import {applicationLink} from './applicationLink.js';

/**
 * Recruitment interviews on the API's side: who may be in an interview's call and when (the
 * voice service asks), the reminder the day before, and how long applications are kept. Same
 * windows as apps/web/lib/interviews.ts.
 */

/** The call opens this long before the start, and stays open this long after the planned end. */
export const CALL_OPENS_BEFORE_MS = 15 * 60_000;
export const CALL_STAYS_AFTER_MS = 30 * 60_000;

type Slot = {startsAt: Date; durationMin: number};

export const isCallOpen = (slot: Slot, now = Date.now()) =>
    now >= slot.startsAt.getTime() - CALL_OPENS_BEFORE_MS
    && now <= slot.startsAt.getTime() + slot.durationMin * 60_000 + CALL_STAYS_AFTER_MS;

/** Handles a recruitment's applications: manages them all, or reviews and is a responsable of its pôle (web lib/recruitments.ts). */
export function handlesApplications(permissions: string[], userId: string, responsableIds: readonly string[]): boolean {
    if (hasPermission(permissions, 'recruitments.manage')) return true;
    return hasPermission(permissions, 'recruitments.review') && responsableIds.includes(userId);
}

export type InterviewRoom = Slot & {
    applicationId: string;
    withdrawn: boolean;
    firstName: string;
    /** Who handles the recruitment: its pôle's responsables, its interviewers, and this interview's participants */
    responsableIds: string[];
};

/** An interview as the voice service's authorization needs it. */
export async function findInterview(interviewId: string): Promise<InterviewRoom | null> {
    const slot = await prisma.recruitmentInterview.findUnique({
        where: {id: interviewId},
        select: {
            startsAt: true, durationMin: true, applicationId: true,
            application: {select: {firstName: true, withdrawnAt: true}},
            recruitment: {select: {category: {select: {members: {select: {userId: true}}}}, interviewers: {select: {userId: true}}}},
            participants: {select: {userId: true}},
        },
    });
    if (!slot) return null;
    return {
        startsAt: slot.startsAt, durationMin: slot.durationMin, applicationId: slot.applicationId,
        withdrawn: !!slot.application.withdrawnAt, firstName: slot.application.firstName || 'La personne',
        responsableIds: [...new Set([
            ...(slot.recruitment.category?.members.map(m => m.userId) ?? []),
            ...slot.recruitment.interviewers.map(i => i.userId),
            ...slot.participants.map(p => p.userId),
        ])],
    };
}

// ---- The reminder, the day before ----

const REMIND_WITHIN_MS = 24 * 3600_000;
/** No reminder for an interview booked in the last hours: its confirmation is fresh. */
const FRESH_BOOKING_MS = 3 * 3600_000;
const PARIS = 'Europe/Paris';

function slotLabel(slot: Slot): string {
    const day = slot.startsAt.toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', timeZone: PARIS});
    const hour = slot.startsAt.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit', timeZone: PARIS});
    return `${day} à ${hour}`;
}

const escape = (s: string) => s.replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]!));

let resend: Resend | null = null;

/** Reminds the person (and whoever holds it) of each interview in the next 24 hours, once. Returns how many. */
export async function sendInterviewReminders(now = new Date()): Promise<number> {
    const due = await prisma.recruitmentInterview.findMany({
        where: {
            reminderSentAt: null,
            startsAt: {gt: new Date(now.getTime() + 60 * 60_000), lte: new Date(now.getTime() + REMIND_WITHIN_MS)},
            createdAt: {lte: new Date(now.getTime() - FRESH_BOOKING_MS)},
            application: {withdrawnAt: null},
        },
        select: {
            id: true, startsAt: true, durationMin: true, teamsJoinUrl: true,
            participants: {select: {user: {select: {email: true}}}},
            application: {select: {id: true, firstName: true, lastName: true, email: true, recruitment: {select: {title: true, contactEmail: true}}}},
        },
        take: 50,
    });
    if (!due.length) return 0;
    if (process.env.RESEND_API_KEY) resend ??= new Resend(process.env.RESEND_API_KEY);

    for (const slot of due) {
        // Marked first: a failing e-mail is never sent twice an hour
        const claimed = await prisma.recruitmentInterview.updateMany({where: {id: slot.id, reminderSentAt: null}, data: {reminderSentAt: now}});
        if (claimed.count !== 1 || !resend) continue;
        const {application} = slot;
        const when = slotLabel(slot);
        const title = application.recruitment.title;
        if (application.email) {
            const link = applicationLink(APP_URL, application.id);
            const {html} = renderEmailTemplate({
                title: 'Votre entretien approche',
                content: `<p>Bonjour ${escape(application.firstName)},</p>
                    <p>Nous vous retrouvons <strong>${escape(when)}</strong> (heure de Paris) pour votre entretien « ${escape(title)} ».</p>
                    ${slot.teamsJoinUrl
                        ? `<p>Il se tient sur <strong>Microsoft Teams</strong>, depuis votre navigateur ou l'application, sans compte Microsoft : <a href="${escape(slot.teamsJoinUrl)}">rejoindre la réunion</a>. Si vous patientez dans la salle d'attente, l'équipe vous fera entrer.</p>`
                        : `<p>Il se tient en appel dans Solar : ouvrez votre lien au moment de l'entretien (15 minutes avant au plus tôt), et autorisez le micro (la caméra, si vous le souhaitez).</p>`}
                    <p style="margin:24px 0"><a href="${link}" style="background:#8cc088;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">Ma candidature</a></p>
                    <p>Un empêchement ? Vous pouvez déplacer ou annuler l'entretien avec ce lien jusqu'à deux heures avant.</p>`,
                footer: 'Vous recevez cet e-mail parce que vous avez réservé un entretien avec Le Trèfle 2.0.',
                showSolarLink: false,
            });
            const {error} = await resend.emails.send({
                from: 'Le Trèfle 2.0 <noreply@solar.letrefle.org>', to: application.email,
                ...(application.recruitment.contactEmail ? {replyTo: application.recruitment.contactEmail} : {}),
                subject: `Rappel : votre entretien ${when}`, html,
            });
            if (error) console.warn('[recruitments] reminder not sent:', error.message);
        }
        const name = [application.firstName, application.lastName].filter(Boolean).join(' ');
        for (const {user} of slot.participants) {
            if (!user.email) continue;
            const {html} = renderEmailTemplate({
                title: 'Entretien demain',
                content: `<p>Vous tenez l'entretien de <strong>${escape(name)}</strong> (« ${escape(title)} ») <strong>${escape(when)}</strong>.</p>
                    ${slot.teamsJoinUrl
                        ? `<p>Sur Microsoft Teams : <a href="${escape(slot.teamsJoinUrl)}">rejoindre la réunion</a> (la personne patiente dans la salle d'attente). <a href="${APP_URL}/app/recruitments/candidatures/${application.id}">Ouvrir la candidature dans Solar</a>.</p>`
                        : `<p><a href="${APP_URL}/app/recruitments/candidatures/${application.id}">Ouvrir la candidature dans Solar</a> : l'appel s'y rejoint 15 minutes avant.</p>`}`,
                footer: 'Vous recevez cet e-mail parce que vous tenez cet entretien.',
            });
            const {error} = await resend.emails.send({
                from: 'Le Trèfle 2.0 <noreply@solar.letrefle.org>', to: user.email,
                subject: `[Recrutement] Entretien ${when} : ${name}`, html,
            });
            if (error) console.warn('[recruitments] reminder not sent:', error.message);
        }
    }
    return due.length;
}

export function startInterviewReminders() {
    const run = () => sendInterviewReminders().catch(e => console.warn('[recruitments] reminders failed:', e));
    void run();
    return setInterval(run, 10 * 60_000);
}

// ---- Retention ----

/** An application is erased two years after the last exchange with the person, as the privacy policy says. */
export const APPLICATIONS_KEPT_YEARS = 2;

export async function purgeApplications(now = new Date()): Promise<number> {
    const before = new Date(now);
    before.setFullYear(before.getFullYear() - APPLICATIONS_KEPT_YEARS);
    // Its events, and its interview slot's booking, go with it (cascade / set null)
    return (await prisma.recruitmentApplication.deleteMany({where: {lastContactAt: {lt: before}}})).count;
}
