/**
 * How many new écoutes the public widget opens (F14). Resuming one is free; opening one costs a
 * proof of work, and on top of that: a few per hour from one address (an IPv6 /64 counting as one
 * address, a single machine usually holds the whole of it), and no more than a queue's worth of
 * web écoutes waiting for a volunteer at once, so a script cannot bury genuine people in fake ones.
 */

export const NEW_ECOUTES_PER_HOUR = 4;
export const MAX_WAITING_WEB_ECOUTES = 30;
const HOUR = 60 * 60 * 1000;

/** The address an opening is counted against: IPv4 as is, IPv6 by its /64 */
export function openerKey(ip: string): string {
    const address = ip.replace(/^::ffff:/i, '');
    if (!address.includes(':')) return address;
    const [head, tail = ''] = address.split('::');
    const left = head ? head.split(':') : [];
    const right = tail ? tail.split(':') : [];
    const groups = address.includes('::')
        ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
        : left;
    return groups.slice(0, 4).map(g => (parseInt(g || '0', 16) || 0).toString(16)).join(':') + '::/64';
}

const openings = new Map<string, number[]>();

/** Counts an opening for this address, or false when it already opened its share this hour */
export function takeOpening(ip: string, now = Date.now()): boolean {
    const key = openerKey(ip);
    const recent = (openings.get(key) ?? []).filter(t => now - t < HOUR);
    if (recent.length >= NEW_ECOUTES_PER_HOUR) {
        openings.set(key, recent);
        return false;
    }
    recent.push(now);
    openings.set(key, recent);
    if (openings.size > 10_000) {
        for (const [k, times] of openings) if (!times.some(t => now - t < HOUR)) openings.delete(k);
    }
    return true;
}

export function resetOpenings() {
    openings.clear();
}
