import {Resend} from 'resend';
import {prisma} from '../prisma.js';
import {APP_URL} from '../env.js';
import {renderEmailTemplate} from './email-template.js';

/**
 * E-mails to volunteers who have not used their invitation (VolunteerInvitation, written by the
 * website: apps/web/lib/invitationMail.ts): a reminder in its last 24 hours, then, once the link
 * expired, how to get a new one by themselves. Each once per link; nothing to anyone who chose a
 * password or signed in with Discord, nor for accounts invited before invitations were followed.
 */

const DAY_MS = 24 * 3600_000;
/** After an outage: no "your link just expired" weeks later */
const EXPIRED_NOTICE_WITHIN_MS = 7 * DAY_MS;
/** Resend refuses e-mails sent too fast */
const PAUSE_MS = 600;
const CHECK_MS = 10 * 60_000;
/** How Better Auth names its reset links in the verification table */
const RESET_LINK_PREFIX = 'reset-password:';

const escape = (s: string) => s.replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]!));

const button = (url: string, label: string) =>
    `<p style="text-align:center;margin:30px 0"><a href="${escape(url)}" style="background:#8cc088;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">${label}</a></p>`;

/** The invitation's own link again, as the website wrote it */
export const invitationUrl = (appUrl: string, token: string) =>
    `${appUrl}/api/auth/reset-password/${encodeURIComponent(token)}?callbackURL=${encodeURIComponent(`${appUrl}/auth/reset-password`)}`;

export function reminderEmail(name: string, expiresAt: Date, url: string) {
    const until = expiresAt.toLocaleString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris'});
    return {
        subject: 'Le Trèfle 2.0 - Plus que 24 heures pour choisir votre mot de passe',
        title: 'Plus que 24 heures',
        content: `<p>Bonjour ${escape(name)},</p>
            <p>Attention, il vous reste <strong>moins de 24 heures</strong> pour choisir votre mot de passe et ouvrir votre compte bénévole : votre lien d'invitation expire <strong>${until}</strong> (heure de Paris).</p>
            ${button(url, 'Choisir mon mot de passe')}
            <p>Cela ne prend qu'une minute. Une difficulté ? Répondez à la personne qui coordonne votre équipe.</p>`,
    };
}

export function expiredEmail(name: string, email: string, appUrl: string) {
    return {
        subject: 'Le Trèfle 2.0 - Votre lien d\'invitation a expiré',
        title: 'Votre lien a expiré',
        content: `<p>Bonjour ${escape(name)},</p>
            <p>Votre lien d'invitation a expiré, mais votre compte vous attend toujours. Vous pouvez recevoir un nouveau lien vous-même :</p>
            <ol>
                <li>Ouvrez la page « Mot de passe oublié » avec le bouton ci-dessous.</li>
                <li>Entrez votre adresse e-mail, <strong>${escape(email)}</strong>, puis appuyez sur « Envoyer le lien ».</li>
                <li>Ouvrez l'e-mail reçu dans l'heure : ce nouveau lien n'est valable qu'<strong>une heure</strong>. Pensez à regarder dans les courriers indésirables.</li>
                <li>Choisissez votre mot de passe, puis connectez-vous.</li>
            </ol>
            ${button(`${appUrl}/auth/forgot-password`, 'Recevoir un nouveau lien')}
            <p>Une difficulté ? Répondez à la personne qui coordonne votre équipe.</p>`,
    };
}

let resend: Resend | null = null;

/** Sends what is due by `now`. Returns how many e-mails went. */
export async function sendInvitationNotices(now = new Date(), pauseMs = PAUSE_MS): Promise<number> {
    if (!process.env.RESEND_API_KEY) return 0;
    resend ??= new Resend(process.env.RESEND_API_KEY);
    const unused = {
        lastLoginAt: null, accounts: {none: {}},
        OR: [{banned: false}, {banned: null}], NOT: {email: {endsWith: '@compte-supprime.invalid'}},
    };
    // A message to an address that refused the invitation would be refused too
    const reachable = {delivery: {not: 'bounced'}};
    const select = {userId: true, expiresAt: true, user: {select: {name: true, email: true}}};
    const [ending, ended] = await Promise.all([
        prisma.volunteerInvitation.findMany({
            where: {...reachable, reminderSentAt: null, expiresAt: {gt: now, lte: new Date(now.getTime() + DAY_MS)}, user: unused},
            select, take: 50, orderBy: {expiresAt: 'asc'},
        }),
        prisma.volunteerInvitation.findMany({
            where: {...reachable, expiredNoticeSentAt: null, expiresAt: {gt: new Date(now.getTime() - EXPIRED_NOTICE_WITHIN_MS), lte: now}, user: unused},
            select, take: 50, orderBy: {expiresAt: 'asc'},
        }),
    ]);

    let sent = 0;
    for (const [kind, rows] of [['reminder', ending], ['expired', ended]] as const) {
        for (const {userId, expiresAt, user} of rows) {
            let mail;
            if (kind === 'reminder') {
                const link = await prisma.verification.findFirst({
                    where: {value: userId, identifier: {startsWith: RESET_LINK_PREFIX}, expiresAt},
                    select: {identifier: true},
                });
                // Used an instant ago
                if (!link) continue;
                mail = reminderEmail(user.name, expiresAt, invitationUrl(APP_URL, link.identifier.slice(RESET_LINK_PREFIX.length)));
            } else {
                mail = expiredEmail(user.name, user.email, APP_URL);
            }
            // Marked first, for this very link: never sent twice, even if the invitation is sent again meanwhile
            const claimed = kind === 'reminder'
                ? await prisma.volunteerInvitation.updateMany({where: {userId, expiresAt, reminderSentAt: null}, data: {reminderSentAt: now}})
                : await prisma.volunteerInvitation.updateMany({where: {userId, expiresAt, expiredNoticeSentAt: null}, data: {expiredNoticeSentAt: now}});
            if (claimed.count !== 1) continue;
            const {html} = renderEmailTemplate({title: mail.title, content: mail.content, footer: 'Vous recevez cet e-mail parce qu\'un compte bénévole a été créé pour vous.'});
            const error = await resend.emails.send({from: 'Le Trèfle 2.0 <noreply@solar.letrefle.org>', to: user.email, subject: mail.subject, html})
                .then(r => r.error, (e: Error) => e);
            if (error) console.warn(`[invitations] ${kind} not sent:`, error.message);
            else sent++;
            // Shown on the Bénévoles page, and no longer once one goes
            await prisma.volunteerInvitation.updateMany({where: {userId, expiresAt}, data: {sendError: error ? (error.message || 'refusé').slice(0, 300) : null}});
            await new Promise(resolve => setTimeout(resolve, pauseMs));
        }
    }
    return sent;
}

// ---- Did the invitation arrive? ----

const DELIVERY_CHECK_MS = 60_000;
/** Mail servers accept or refuse within this long */
const DELIVERY_WITHIN_MS = 3 * DAY_MS;

/**
 * What Resend last knew of an e-mail, as Solar keeps it; null: no news yet. "opened" and "clicked"
 * (only if tracking were turned on at Resend) count as received, and nothing more is kept.
 */
export function deliveryOf(event: string): {delivery: 'delivered' | 'bounced'; sendError?: string} | null {
    switch (event) {
        case 'delivered': case 'opened': case 'clicked':
            return {delivery: 'delivered'};
        case 'complained':
            return {delivery: 'delivered', sendError: 'reçu, mais classé comme indésirable'};
        case 'bounced':
            return {delivery: 'bounced', sendError: 'refusé par la messagerie du destinataire (adresse inexistante ou boîte pleine)'};
        case 'suppressed':
            return {delivery: 'bounced', sendError: 'adresse bloquée par Resend après un refus ou un signalement précédent'};
        case 'failed': case 'canceled':
            return {delivery: 'bounced', sendError: 'l\'envoi a échoué chez Resend'};
        default:
            return null;
    }
}

/** A key that may only send cannot read: said once, and the panel stays at « Envoyé » */
let cannotRead = false;

/** Asks Resend about the invitations sent whose arrival is not known. Returns how many were settled. */
export async function checkDeliveries(now = new Date(), pauseMs = PAUSE_MS): Promise<number> {
    if (!process.env.RESEND_API_KEY || cannotRead) return 0;
    resend ??= new Resend(process.env.RESEND_API_KEY);
    const waiting = await prisma.volunteerInvitation.findMany({
        where: {delivery: 'sent', emailId: {not: null}, sentAt: {gt: new Date(now.getTime() - DELIVERY_WITHIN_MS)}},
        select: {userId: true, emailId: true}, take: 50, orderBy: {sentAt: 'desc'},
    });
    let settled = 0;
    for (const {userId, emailId} of waiting) {
        const {data, error} = await resend.emails.get(emailId!);
        if (error?.name === 'restricted_api_key') {
            cannotRead = true;
            console.warn('[invitations] RESEND_API_KEY may only send: whether invitations arrive is not followed (a "Full access" key is needed)');
            return settled;
        }
        const news = data && deliveryOf(data.last_event);
        // For this very e-mail: the invitation may have been sent again meanwhile
        if (news) settled += (await prisma.volunteerInvitation.updateMany({where: {userId, emailId}, data: news})).count;
        await new Promise(resolve => setTimeout(resolve, pauseMs));
    }
    return settled;
}

/** Its purpose is served once they have signed in: nothing of it is kept */
export const purgeUsedInvitations = () => prisma.volunteerInvitation.deleteMany({where: {user: {lastLoginAt: {not: null}}}});

/** Never twice at once */
function every(ms: number, job: () => Promise<unknown>) {
    let running = false;
    const run = async () => {
        if (running) return;
        running = true;
        await job().catch(e => console.warn('[invitations]', e));
        running = false;
    };
    void run();
    return setInterval(run, ms);
}

export function startInvitationNotices() {
    every(CHECK_MS, async () => {
        await purgeUsedInvitations();
        await sendInvitationNotices();
    });
    every(DELIVERY_CHECK_MS, () => checkDeliveries());
}
