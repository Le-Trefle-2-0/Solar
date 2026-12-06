import {prisma} from '../prisma.js';
import {splitRoles} from './roleAssignment.js';
import {activeManagerIds, isActiveManager} from './activeManagers.js';
import {getUserPermissions, parsePermissions} from './permissions.js';

/**
 * Support in a voice écoute: the volunteer in the call asks for it; a manager on duty (an active
 * manager of the permanence, #334) or a holder of tickets.voice_support (by default the head of the
 * listening department) may then listen in, without a microphone. The volunteer sees who listens
 * and can withdraw the request, which lets them out; the person is never told (the voice service
 * sends them nothing about it). Only while the call goes on and the request stands.
 */

export const VOICE_SUPPORT_PERMISSION = 'tickets.voice_support';

/**
 * Holds the permission itself: as for the écoutes' calls (#333), admin.sudo alone does not make
 * one listen in (the owner holds every permission by name, and keeps it).
 */
export const holdsVoiceSupport = (permissions: string[]) => permissions.includes(VOICE_SUPPORT_PERMISSION);

/** May listen in on a call that asks for support: on duty as a manager, or by permission. */
export function mayListenIn(input: {permissions: string[]; activeManager: boolean}): boolean {
    return input.activeManager || holdsVoiceSupport(input.permissions);
}

export async function canListenIn(userId: string, permissions: string[]): Promise<boolean> {
    return holdsVoiceSupport(permissions) || await isActiveManager(userId, permissions);
}

/**
 * Whom to alert when support is asked: the managers on duty, and the members whose roles name the
 * permission (not those holding it through admin.sudo: the board is not paged for each call).
 * The volunteer asking is left out.
 */
export async function supporterIds(exceptUserId: string): Promise<string[]> {
    const roles = (await prisma.role.findMany({select: {name: true, permissions: true}}))
        .filter(r => parsePermissions(r.permissions, r.name).includes(VOICE_SUPPORT_PERMISSION))
        .map(r => r.name);
    const holders = roles.length
        ? (await prisma.user.findMany({
            where: {OR: roles.map(name => ({role: {contains: name}}))},
            select: {id: true, role: true},
        })).filter(u => splitRoles(u.role).some(r => roles.includes(r))).map(u => u.id)
        : [];
    const candidates = [...new Set([...await activeManagerIds(), ...holders])].filter(id => id !== exceptUserId);
    const allowed: string[] = [];
    for (const id of candidates) {
        // Their effective rights: 2FA, account standing, a role that still holds it
        if (await canListenIn(id, await getUserPermissions(id))) allowed.push(id);
    }
    return allowed;
}
