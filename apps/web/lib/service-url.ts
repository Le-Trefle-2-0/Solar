/**
 * A service's address (API, realtime, voice) in the browser. The site is built once, with the
 * production addresses inlined (NEXT_PUBLIC_*), and also served as the review demo on another
 * domain (demo.letrefle.org, scripts/deploy/demo.sh). There, a service named after the site's
 * domain (api.letrefle.org for letrefle.org) is the one named after the page's domain
 * (api.demo.letrefle.org): a demo page never calls the production services.
 */
export function followSiteDomain(configured: string, builtFor: string | undefined, pageHost: string | undefined): string {
    if (!configured || !builtFor || !pageHost) return configured;
    let service: URL, site: URL;
    try {
        service = new URL(configured);
        site = new URL(builtFor);
    } catch {
        return configured;
    }
    if (pageHost === site.host) return configured;
    if (service.host === site.host) service.host = pageHost;
    else if (service.host.endsWith(`.${site.host}`)) service.host = service.host.slice(0, -site.host.length) + pageHost;
    else return configured;
    return service.toString().replace(/\/$/, "");
}

/** In the browser: followSiteDomain for this page; elsewhere the address as configured */
export function browserServiceUrl(configured: string | undefined): string {
    const value = (configured ?? "").trim();
    if (typeof window === "undefined") return value;
    return followSiteDomain(value, process.env.NEXT_PUBLIC_APP_URL, window.location.host);
}
