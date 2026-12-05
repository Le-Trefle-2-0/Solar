/**
 * Notices that Solar itself writes in a chat (a trainee starts or stops observing…): stored with
 * no user and this marker in `externalAuthor`, so they need no column of their own, and shown as
 * a line of the chat rather than as somebody's message.
 */
export const SYSTEM_MARKER = {system: true} as const;

/** How such a notice names its author, in the API and on the socket. */
export const SYSTEM_AUTHOR = {id: 'system', name: 'Solar', image: null, role: 'system'} as const;

export function isSystemMarker(externalAuthor: unknown): boolean {
    return !!externalAuthor && typeof externalAuthor === 'object' && (externalAuthor as {system?: unknown}).system === true;
}
