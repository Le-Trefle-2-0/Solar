import type {FastifyInstance} from 'fastify';
import {prisma} from '../../prisma.js';
import {readBotHealth, verdict, type BotHealth} from '../../lib/botHealth.js';

/**
 * What the status page's monitoring reads (#346), without any secret: whether the database
 * answers, and whether the Discord bot is connected. Nothing else (no version, no latency, no
 * error message). /health stays as it is: the deployment checks it and it must stay instant.
 *
 * - database: 'ok' or 'down' (no answer within 3 seconds).
 * - bot: 'ok', 'down' (silent or away from Discord for 3 minutes, as for the e-mail alerts),
 *   or 'unknown' (it never reported to this Solar, or the database does not answer).
 *
 * Always 200 while the API runs: the monitoring tells the API itself from its parts.
 */

export interface PublicStatusDeps {
    pingDatabase: () => Promise<void>;
    botHealth: () => Promise<BotHealth | null>;
    now: () => number;
}

const defaultDeps: PublicStatusDeps = {
    pingDatabase: async () => {
        await prisma.$queryRaw`SELECT 1`;
    },
    botHealth: readBotHealth,
    now: Date.now,
};

const within = <T>(promise: Promise<T>, ms: number) => Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms).unref()),
]);

export async function registerPublicStatusRoutes(app: FastifyInstance, deps: PublicStatusDeps = defaultDeps) {
    app.get('/v1/status', {config: {rateLimit: {max: 60, timeWindow: '1 minute'}}}, async (_req, reply) => {
        const database = await within(deps.pingDatabase(), 3000).then(() => 'ok' as const, () => 'down' as const);
        let bot: 'ok' | 'down' | 'unknown' = 'unknown';
        if (database === 'ok') {
            const health = await within(deps.botHealth(), 3000).catch(() => null);
            if (health) bot = verdict(health, deps.now()) === 'ok' ? 'ok' : 'down';
        }
        reply.header('cache-control', 'no-store');
        return reply.send({database, bot});
    });
}
