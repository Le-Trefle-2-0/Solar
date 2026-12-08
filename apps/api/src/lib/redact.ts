/**
 * Removes credentials from a URL before it is logged: tokens, keys, and the voice link's `t` (the
 * visitor's credential for their call) with its `e` and any `sig`.
 */
export function redactUrl(url: string): string {
    return url.replace(/([?&](?:token|key|jwt|secret|password|sig|t|e)=)[^&#]*/gi, '$1[redacted]');
}
