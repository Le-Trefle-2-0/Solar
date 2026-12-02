import {ALL_PERMISSIONS, type Permission} from './permissionCatalogue.js';

/**
 * Two-factor authentication is required for every privileged permission (#17). Without it, an
 * account only keeps what a listening volunteer (or one in training) needs; the rest is withheld
 * until 2FA is enabled. Anything not listed here is privileged, new permissions included.
 * Same rules as apps/web/lib/twoFactorGate.ts.
 */
export const BASIC_PERMISSIONS: readonly Permission[] = [
    'tickets.send_message', 'tickets.close', 'tickets.transmission', 'tickets.launch_voice', 'tickets.spectate',
    'permanence.register', 'permanence.unregister',
];

const BASIC = new Set<string>(BASIC_PERMISSIONS);

export function applyTwoFactorGate(granted: string[], hasTwoFactor: boolean)
    : {permissions: string[]; needsTwoFactor: boolean} {
    if (hasTwoFactor || twoFactorBypassed()) return {permissions: granted, needsTwoFactor: false};
    // admin.sudo stands for every permission, so it still leaves the basic ones
    const held = granted.includes('admin.sudo') ? [...ALL_PERMISSIONS] : granted;
    return {
        permissions: held.filter(p => BASIC.has(p)),
        needsTwoFactor: held.some(p => !BASIC.has(p)),
    };
}

/**
 * DEV_SKIP_TWO_FACTOR=true lifts the requirement on a development machine, so an administrator
 * can work without setting up 2FA. Ignored in production, and whenever the site is served over
 * https (BETTER_AUTH_URL, else NEXT_PUBLIC_APP_URL): it can never apply to a real deployment.
 */
export function twoFactorBypassed(env: Record<string, string | undefined> = process.env): boolean {
    if (env.DEV_SKIP_TWO_FACTOR !== 'true' || env.NODE_ENV === 'production') return false;
    const url = env.BETTER_AUTH_URL || env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
    if (!url.startsWith('http://')) return false;
    if (!warned) {
        warned = true;
        console.warn('[2FA] DEV_SKIP_TWO_FACTOR: two-factor authentication is not required (development only)');
    }
    return true;
}

let warned = false;
