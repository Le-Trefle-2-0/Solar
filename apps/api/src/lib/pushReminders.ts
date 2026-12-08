import type {PushNotice} from './push.js';

/**
 * The wording and timing of two reminders the API pushes on its own (push.ts sends them):
 * a transmission still to write, and a permanence in the coming days with roles unfilled.
 * Pure functions, so the rules are tested without a database.
 */

const ref = (id: number) => String(id).padStart(5, '0');

export type TransmissionStage = '30m' | '24h';

/** Which reminder is due for an écoute first seen closed at `seenAt`, if any. */
export function transmissionStage(seenAt: number, now: number): TransmissionStage | null {
    const elapsed = now - seenAt;
    if (elapsed >= 24 * 60 * 60_000) return '24h';
    if (elapsed >= 30 * 60_000) return '30m';
    return null;
}

export function transmissionNotice(ticketId: number, channelId: string, stage: TransmissionStage): PushNotice {
    return {
        title: 'Transmission à rédiger',
        body: stage === '24h'
            ? `L'écoute n°${ref(ticketId)} attend toujours sa transmission.`
            : `L'écoute n°${ref(ticketId)} est terminée : pensez à rédiger sa transmission.`,
        data: {kind: 'transmission', channelId},
        key: `transmission:${channelId}`,
        categoryId: 'transmission',
    };
}

export type GapStage = '48h' | '12h';

/** Which alert is due for a permanence starting at `start`: none once it has started. */
export function gapStage(start: number, now: number): GapStage | null {
    const ahead = start - now;
    if (ahead <= 0) return null;
    if (ahead <= 12 * 60 * 60_000) return '12h';
    if (ahead <= 48 * 60 * 60_000) return '48h';
    return null;
}

export interface Gap {
    role: string;
    missing: number;
}

/** The volunteers still missing, by role (a role may have several slots: their gaps add up). */
export function gapsOf(slots: Array<{role: string; goal: number; filled: number}>): Gap[] {
    const byRole = new Map<string, number>();
    for (const s of slots) {
        const missing = Math.max(0, s.goal - s.filled);
        if (missing) byRole.set(s.role, (byRole.get(s.role) ?? 0) + missing);
    }
    return [...byRole].map(([role, missing]) => ({role, missing}));
}

/** A classic reinforcement (come and take écoutes), or a voice one (take voice écoutes). */
export type ReinforcementKind = 'classic' | 'voice';

/**
 * Whether a volunteer takes reinforcement calls now: on, and not paused (time off). A voice
 * reinforcement only for those who also said they are available for one.
 */
export function reinforcementWanted(
    prefs: {reinforcementCalls: boolean; reinforcementPausedUntil: Date | null; reinforcementVoice?: boolean},
    now: number,
    kind: ReinforcementKind = 'classic',
): boolean {
    if (!prefs.reinforcementCalls) return false;
    if (kind === 'voice' && !prefs.reinforcementVoice) return false;
    return !prefs.reinforcementPausedUntil || prefs.reinforcementPausedUntil.getTime() <= now;
}

export function reinforcementNotice(event: {id: string; title: string}, waiting: number, kind: ReinforcementKind = 'classic'): PushNotice {
    const queue = waiting === 0 ? '' : waiting === 1 ? ' : 1 écoute attend' : ` : ${waiting} écoutes attendent`;
    if (kind === 'voice') {
        return {
            title: 'Renfort vocal demandé',
            body: `La permanence « ${event.title} » a besoin de renfort pour des écoutes vocales${queue}. Pouvez-vous la rejoindre ?`,
            data: {kind: 'reinforcement', eventId: event.id, voice: true},
            key: `reinforcement:${event.id}:voice`,
            categoryId: 'reinforcement',
        };
    }
    return {
        title: 'Renfort demandé',
        body: `La permanence « ${event.title} » manque de bénévoles${queue}. Pouvez-vous la rejoindre ?`,
        data: {kind: 'reinforcement', eventId: event.id},
        key: `reinforcement:${event.id}`,
        categoryId: 'reinforcement',
    };
}

const whenFormat =new Intl.DateTimeFormat('fr-FR', {weekday: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris'});

export function planningGapNotice(event: {id: string; title: string; start: Date}, gaps: Gap[]): PushNotice {
    const list = gaps.map(g => `${g.missing} ${g.role}`).join(', ');
    return {
        title: 'Permanence incomplète',
        body: `« ${event.title} », ${whenFormat.format(event.start)} : il manque ${list}.`,
        data: {kind: 'planning', eventId: event.id},
        key: `gaps:${event.id}`,
    };
}
