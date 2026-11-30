import {isInternal} from './internalAuth.js';

/** Applies to every route, per client IP. Our own services are exempt. */
export const GLOBAL_RATE_LIMIT = {global: true, max: 600, timeWindow: '1 minute', allowList: isInternal};

/** Route option for a tighter, per-route limit. */
export const limitPerMinute = (max: number) => ({config: {rateLimit: {max, timeWindow: '1 minute'}}});

/** TRUST_PROXY: "true", or the proxies' addresses/subnets ("loopback", "10.0.0.1, 10.0.0.0/8"). Unset: trust none. */
export function trustProxySetting(value = process.env.TRUST_PROXY): boolean | string {
    if (!value || value === 'false') return false;
    if (value === 'true') return true;
    // Since Fastify 5.12 a hop count trusts no one (a client could forge the hops), so every visitor would
    // share the proxy's address and its rate limit. Refuse to start rather than fail that quietly.
    if (/^\d+$/.test(value.trim())) {
        throw new Error(`TRUST_PROXY=${value}: a number of hops is no longer supported. Give the proxy's address instead (e.g. TRUST_PROXY=loopback when it runs on the same machine).`);
    }
    return value;
}
