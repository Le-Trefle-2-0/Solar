import type {FastifyInstance} from 'fastify';
import {redactUrl} from './redact.js';

/**
 * One line per request ("GET /v1/planning 200 12ms"), instead of Fastify's two JSON lines
 * ("incoming request", "request completed") that say nothing about the route on the second one.
 *
 * Machines' routine traffic, many times a minute, is only logged at the debug level
 * (LOG_LEVEL=debug shows it): the bot's and the websocket server's polling and checks, the web
 * app's periodic refreshes, CORS preflights and health checks. As soon as one of them fails or is
 * slow, it is logged like any other request.
 */

/** Slower than this, a routine request is worth a line. */
export const SLOW_REQUEST_MS = 1000;

/** Service-to-service and health traffic, whatever the method. */
const ROUTINE_PREFIXES = ['/health', '/v1/internal/', '/v1/keys/check'];

/** Read again and again by the bot and the web app: routine when only read (GET). */
const ROUTINE_READS = [
    '/v1/bot/',
    '/v1/permanence/presence',
    '/v1/permanence/spectate',
    '/v1/notifications/',
    '/v1/voice/status',
];

export type RequestLogLevel = 'debug' | 'info' | 'warn' | 'error';

export function isRoutineRequest(method: string, url: string): boolean {
    const path = url.split('?')[0];
    if (method === 'OPTIONS' || method === 'HEAD') return true;
    if (ROUTINE_PREFIXES.some(p => path === p || path.startsWith(p))) return true;
    return method === 'GET' && ROUTINE_READS.some(p => path === p || path.startsWith(p));
}

export function requestLogLevel(r: {method: string; url: string; statusCode: number; ms: number}): RequestLogLevel {
    if (r.statusCode >= 500) return 'error';
    if (r.statusCode >= 400) return 'warn';
    if (r.ms >= SLOW_REQUEST_MS) return 'info';
    return isRoutineRequest(r.method, r.url) ? 'debug' : 'info';
}

/** Needs `disableRequestLogging: true` on the Fastify instance, or every request is logged twice. */
export function registerRequestLog(app: FastifyInstance) {
    app.addHook('onResponse', async (req, reply) => {
        const ms = Math.round(reply.elapsedTime);
        const url = redactUrl(req.url ?? '');
        const level = requestLogLevel({method: req.method, url, statusCode: reply.statusCode, ms});
        req.log[level](
            {method: req.method, url, statusCode: reply.statusCode, ms, ip: req.ip},
            `${req.method} ${url} ${reply.statusCode} ${ms}ms`,
        );
    });
}
