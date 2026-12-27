/**
 * The review demo's boundaries (scripts/deploy/demo.sh): its accounts end with @demo.letrefle.org,
 * and nothing resets or fills a database unless it is the demo's.
 */

export const DEMO_DOMAIN = 'demo.letrefle.org';

/** @param {string} email */
export const isDemoEmail = (email) => email.trim().toLowerCase().endsWith(`@${DEMO_DOMAIN}`);

/**
 * The database named in a MySQL/MariaDB URL ("solar_demo" in mysql://u:p@host:3306/solar_demo)
 * @param {string} url
 * @returns {string | null}
 */
export function databaseName(url) {
    try {
        const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
        return name || null;
    } catch {
        return null;
    }
}

/**
 * Throws unless this is the demo: SOLAR_DEMO=1 and a database whose name contains "demo"
 * @param {string} url
 * @param {Record<string, string | undefined>} env
 */
export function assertDemoDatabase(url, env) {
    if (env.SOLAR_DEMO !== '1') throw new Error('SOLAR_DEMO=1 is required: this script only fills the review demo');
    const name = databaseName(url);
    if (!name || !/demo/i.test(name)) throw new Error(`The database "${name ?? '?'}" is not the demo's (its name must contain "demo"): nothing done`);
}
