/**
 * The pages of the public site (letrefle.org): the home page and these sections. Not the sign-in
 * pages (/auth), the volunteers' space (/app, /settings) nor a call (/vocal). A page added later
 * stays outside until it is listed here. The chat window and the Google Ads tag show only there.
 */
export const PUBLIC_SECTIONS = ['/benevoles', '/confidentialite', '/don', '/faq', '/legal', '/newsletters', '/partner'];

export function isPublicPage(pathname: string | null | undefined): boolean {
    if (!pathname) return false;
    return pathname === '/' || PUBLIC_SECTIONS.some(p => pathname === p || pathname.startsWith(p + '/'));
}
