import {Resend} from 'resend';
import {prisma} from '../prisma.js';
import {APP_URL} from '../env.js';
import {renderEmailTemplate} from './email-template.js';
import type {PushNotice} from './push.js';

/**
 * Telling the volunteers registered on permanences that they changed under them: cancelled or
 * restored (#329), or deleted, one at a time or a whole period at once (#328). One push notice
 * and one e-mail per volunteer, listing every permanence of theirs concerned.
 */

export type PlanningChange = 'cancelled' | 'restored' | 'deleted';

export type ChangedPermanence = {id: string; title: string; start: Date; end: Date};

const dayFormat = new Intl.DateTimeFormat('fr-FR', {weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris'});
const timeFormat = new Intl.DateTimeFormat('fr-FR', {hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris'});

/** "jeudi 3 décembre, 20:00-23:00" */
export function permanenceWhen(p: {start: Date; end: Date}): string {
    return `${dayFormat.format(p.start)}, ${timeFormat.format(p.start)}-${timeFormat.format(p.end)}`;
}

const VERB: Record<PlanningChange, {one: string; many: string}> = {
    cancelled: {one: 'est annulée', many: 'sont annulées'},
    restored: {one: 'est rétablie', many: 'sont rétablies'},
    deleted: {one: 'est supprimée du planning', many: 'sont supprimées du planning'},
};

const HEADLINE: Record<PlanningChange, string> = {
    cancelled: 'Permanence annulée',
    restored: 'Permanence rétablie',
    deleted: 'Permanence supprimée',
};

/** The push notice for one volunteer: their permanences that changed (never empty). */
export function planningChangeNotice(change: PlanningChange, permanences: ChangedPermanence[]): PushNotice {
    const [first] = permanences;
    const body = permanences.length === 1
        ? `La permanence du ${permanenceWhen(first)}, où vous êtes inscrit·e, ${VERB[change].one}.`
        : `${permanences.length} permanences où vous êtes inscrit·e ${VERB[change].many}, à partir du ${permanenceWhen(first)}.`;
    return {
        title: permanences.length === 1 ? HEADLINE[change] : `${HEADLINE[change].replace('Permanence', 'Permanences')}s`,
        body,
        // A deleted permanence has no page left: the planning instead
        data: change === 'deleted' || permanences.length > 1 ? {kind: 'planningChanged'} : {kind: 'planning', eventId: first.id},
        key: `planning-change:${change}:${first.id}`,
    };
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]!));

/** The e-mail for one volunteer: which permanences, why when a reason was given, and where to look. */
export function planningChangeEmail(change: PlanningChange, permanences: ChangedPermanence[], reason?: string | null) {
    const many = permanences.length > 1;
    const subject = many ? `${permanences.length} permanences ${VERB[change].many.replace(' du planning', '')}` : HEADLINE[change];
    const intro = many
        ? `Ces permanences, où vous êtes inscrit·e, ${VERB[change].many} :`
        : `Cette permanence, où vous êtes inscrit·e, ${VERB[change].one} :`;
    const list = permanences.map(p => `<li>${escapeHtml(p.title)} : ${escapeHtml(permanenceWhen(p))}</li>`).join('');
    const why = reason?.trim() ? `<p><strong>Motif :</strong> ${escapeHtml(reason.trim())}</p>` : '';
    const after = change === 'restored'
        ? '<p>Votre inscription est conservée : vous êtes attendu·e comme prévu.</p>'
        : change === 'cancelled'
            ? '<p>Vous n\'avez rien à faire : si elle est rétablie, votre inscription sera conservée et vous serez prévenu·e.</p>'
            : '<p>Vous n\'avez rien à faire : votre inscription disparaît avec elle.</p>';
    const {html} = renderEmailTemplate({
        title: subject,
        content: `<p>Bonjour,</p><p>${intro}</p><ul>${list}</ul>${why}${after}
            <p><a href="${APP_URL}/app/planning" style="color: #3b7037;">Voir le planning</a></p>`,
        footer: 'Vous recevez cet e-mail car vous étiez inscrit·e à cette permanence sur Solar.',
    });
    return {subject, html};
}

/** Each volunteer registered (confirmed or asking) on these permanences, with theirs among them. */
export function byVolunteer<P extends ChangedPermanence>(permanences: Array<P & {userIds: string[]}>): Map<string, P[]> {
    const map = new Map<string, P[]>();
    for (const {userIds, ...p} of permanences) {
        for (const userId of new Set(userIds)) map.set(userId, [...(map.get(userId) ?? []), p as unknown as P]);
    }
    for (const list of map.values()) list.sort((a, b) => a.start.getTime() - b.start.getTime());
    return map;
}

/** Registered volunteers of these permanences, only those not over yet (nobody is told about the past). */
export async function registeredOn(eventIds: string[], now = new Date()): Promise<Array<ChangedPermanence & {userIds: string[]}>> {
    if (!eventIds.length) return [];
    const events = await prisma.event.findMany({
        where: {id: {in: eventIds}, end: {gt: now}},
        select: {
            id: true, title: true, start: true, end: true,
            roleSlots: {select: {registrations: {where: {status: {in: ['confirmed', 'pending']}}, select: {userId: true}}}},
        },
    });
    return events.map(({roleSlots, ...e}) => ({...e, userIds: roleSlots.flatMap(s => s.registrations.map(r => r.userId))}));
}

let resend: Resend | null = null;

/**
 * Pushes and e-mails each volunteer about their permanences that changed, in the background:
 * a failure never reaches the request that caused it. Takes what `registeredOn` read before the
 * change (a deleted permanence has no registrations left to read).
 */
export function notifyPlanningChange(change: PlanningChange, permanences: Array<ChangedPermanence & {userIds: string[]}>, reason?: string | null) {
    const volunteers = byVolunteer(permanences);
    if (!volunteers.size) return;
    void (async () => {
        const {pushPlanningChange} = await import('./push.js');
        const users = await prisma.user.findMany({
            where: {id: {in: [...volunteers.keys()]}, OR: [{banned: null}, {banned: false}]},
            select: {id: true, email: true},
        });
        if (process.env.RESEND_API_KEY) resend ??= new Resend(process.env.RESEND_API_KEY);
        for (const user of users) {
            const theirs = volunteers.get(user.id)!;
            await pushPlanningChange(user.id, planningChangeNotice(change, theirs));
            if (!resend || !user.email) continue;
            const {subject, html} = planningChangeEmail(change, theirs, reason);
            const {error} = await resend.emails.send({
                from: 'Le Trèfle 2.0 <noreply@solar.letrefle.org>',
                to: user.email,
                subject,
                html,
            });
            if (error) console.warn('[planning] e-mail not sent:', error.message);
        }
    })().catch(e => console.warn('[planning] notifying volunteers failed:', e));
}
