import {prisma} from '../prisma.js';
import type {PermanenceStatus} from './permanenceStatus.js';

/**
 * The information message shown on Discord, in the channel of the « Ouvrir une écoute » button,
 * while the permanence takes no new écoute although it was planned to: reception paused, the
 * permanence closed before its planned end, or in its last minutes (new écoutes stop before the
 * end). It tells guides and moderators not to send people to the permanence for now. Set in Configuration › Discord; this text until it is.
 */

export const RECEPTION_NOTICE_KEY = 'reception_notice';
export const RECEPTION_NOTICE_MAX = 1500;

export const DEFAULT_RECEPTION_NOTICE = '⏸️ | La permanence ne prend plus de nouvelles écoutes pour le moment. '
    + 'Guides et modérateurs, merci de ne pas y orienter de nouvelles personnes d\'ici là.';

/** The text to show: the one set, else the default; never longer than allowed. */
export function receptionNoticeText(value: string | null | undefined): string {
    const text = (value ?? '').trim();
    return (text || DEFAULT_RECEPTION_NOTICE).slice(0, RECEPTION_NOTICE_MAX);
}

/** Whether a value may be saved: text, 1500 characters at most (empty: the default again). */
export const isValidReceptionNotice = (value: unknown): value is string =>
    typeof value === 'string' && value.trim().length <= RECEPTION_NOTICE_MAX;

/** The notice when the status calls for one (paused, closed early, last minutes), else null. */
export function noticeFor(status: PermanenceStatus, text: string): string | null {
    if (status.open) return null;
    return status.paused || status.closedEarly || status.cutOff ? text : null;
}

export async function readReceptionNotice(): Promise<string> {
    return receptionNoticeText((await prisma.settings.findUnique({where: {key: RECEPTION_NOTICE_KEY}}))?.value);
}
