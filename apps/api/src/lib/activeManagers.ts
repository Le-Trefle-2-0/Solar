import {prisma} from '../prisma.js';
import {hasPermission} from './roleAssignment.js';
import {getOwnerId} from './permissions.js';
import {JOIN_EARLY_MINUTES, pickCurrentPermanence, type PlanningEvent} from './presence.js';

/**
 * The active manager of a permanence (#334): the one who runs it, usually one person, two while a
 * new manager trains. Managers who come as listeners, or just pass by, are listeners: only the
 * active managers hold a manager's rights on the écoutes (#333).
 *
 * Whose écoutes: the permanence running now (or about to start, when the team arrives), else the
 * last one that ended, whose active managers keep the écoutes still open (waiting, or waiting for
 * their transmission) until the next permanence's managers take over.
 *
 * Becoming one: registered on a planning slot of a manager's role (one that may assign écoutes),
 * on joining the permanence; or, during it, any member present who may assign écoutes takes the
 * role, or is handed it. Leaving the permanence ends it.
 */

/** May be an active manager: assigning écoutes (admin.sudo and the owner included, as decided). */
export const canBeManager = (permissions: string[]) => hasPermission(permissions, 'tickets.attribute');

export type ManagerAction = 'take' | 'release' | 'add' | 'remove' | 'handover';

export type ManagerRefusal = 'forbidden' | 'not_present' | 'not_manager' | 'target_not_present' | 'target_cannot_manage'
    | 'already_manager' | 'not_active_manager';

/**
 * Whether a change of active managers is allowed. take/release: oneself. add/remove/handover:
 * by an active manager, to someone present who may manage (remove: someone active).
 */
export function managerRefusal(input: {
    action: ManagerAction;
    actorCanManage: boolean;
    actorPresent: boolean;
    actorActive: boolean;
    target?: {canManage: boolean; present: boolean; active: boolean};
}): ManagerRefusal | null {
    const {action, target} = input;
    if (!input.actorCanManage) return 'forbidden';
    if (action === 'take') {
        if (!input.actorPresent) return 'not_present';
        return input.actorActive ? 'already_manager' : null;
    }
    if (!input.actorActive) return 'not_active_manager';
    if (action === 'release') return null;
    if (!target) return 'not_manager';
    if (action === 'remove') return target.active ? null : 'not_manager';
    if (!target.present) return 'target_not_present';
    if (!target.canManage) return 'target_cannot_manage';
    if (target.active) return 'already_manager';
    return null;
}

const select = {id: true, title: true, start: true, end: true, channelID: true} as const;

/** The permanence whose écoutes the active managers hold now (see above); null before any. */
export async function referencePermanence(now = new Date()): Promise<PlanningEvent | null> {
    const current = pickCurrentPermanence(await prisma.event.findMany({
        where: {end: {gt: now}, start: {lte: new Date(now.getTime() + JOIN_EARLY_MINUTES * 60_000)}},
        select,
    }), now);
    return current ?? await prisma.event.findFirst({where: {end: {lte: now}}, orderBy: {end: 'desc'}, select});
}

let cache: {at: number; ids: string[]; eventId: string | null} | null = null;
/** Access checks run often (every socket, every channel): read again at most every two seconds. */
const CACHE_MS = 2000;

/** Forget the cached managers (after a change made by this process). */
export function managersChanged() {
    cache = null;
}

/** Active managers of the reference permanence, and its id. */
export async function activeManagers(now = new Date()): Promise<{eventId: string | null; ids: string[]}> {
    if (cache && now.getTime() - cache.at < CACHE_MS && now.getTime() >= cache.at) return cache;
    const permanence = await referencePermanence(now);
    const ids = permanence ? (await prisma.permanenceManager.findMany({
        where: {eventId: permanence.id, until: null},
        orderBy: {since: 'asc'},
        select: {userId: true},
    })).map(r => r.userId) : [];
    cache = {at: now.getTime(), ids: [...new Set(ids)], eventId: permanence?.id ?? null};
    return cache;
}

export const activeManagerIds = async (now = new Date()) => (await activeManagers(now)).ids;

/** The owner joins the people who oversee the écoutes (see ecouteOverseerIds). */
export const withOwner = (ids: string[], ownerId: string | null): string[] =>
    ownerId && !ids.includes(ownerId) ? [...ids, ownerId] : ids;

let ownerCache: {at: number; id: string | null} | null = null;
const OWNER_CACHE_MS = 10_000;

/**
 * Who may open every live écoute: the active managers, and the owner, at any time (reading the
 * conversation and acting on the écoute as an active manager does). Assigning écoutes, the side bar
 * and the manager's notifications stay with the active managers (activeManagerIds).
 */
export async function ecouteOverseerIds(now = new Date()): Promise<string[]> {
    if (!ownerCache || now.getTime() - ownerCache.at >= OWNER_CACHE_MS || now.getTime() < ownerCache.at) {
        ownerCache = {at: now.getTime(), id: await getOwnerId()};
    }
    return withOwner(await activeManagerIds(now), ownerCache.id);
}

/** An active manager now, with a role that still lets them assign écoutes. */
export async function isActiveManager(userId: string, permissions: string[]): Promise<boolean> {
    return canBeManager(permissions) && (await activeManagerIds()).includes(userId);
}

/**
 * Trainees in watch mode (#335): approved once by the active manager, they read every open écoute
 * of the permanence running now, until they stop. Only while it runs.
 */
export async function watchingTraineeIds(now = new Date()): Promise<string[]> {
    const current = pickCurrentPermanence(await prisma.event.findMany({
        where: {end: {gt: now}, start: {lte: new Date(now.getTime() + JOIN_EARLY_MINUTES * 60_000)}},
        select,
    }), now);
    if (!current) return [];
    return [...new Set((await prisma.spectateRequest.findMany({
        where: {eventId: current.id, status: 'approved', ticketId: null},
        select: {userId: true},
    })).map(r => r.userId))];
}
