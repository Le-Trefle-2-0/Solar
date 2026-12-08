import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {defaultDiscordDeps} from '../../lib/discordProfiles.js';
import {discordAccountOf, SYNC_STATE, syncUserFromDiscord} from '../../lib/userDiscordSync.js';
import {canReadWithSignIn} from '../../lib/discordOAuth.js';
import {limitPerMinute} from '../../lib/rateLimit.js';

/**
 * A forced sync asks Discord several times, with the association's bot token when the member's own
 * access fails: at most one a minute per member, whatever the address it comes from.
 */
const FORCED_SYNC_COOLDOWN_MS = 60_000;
const lastForced = new Map<string, number>();

export function mayForceSync(userId: string, now = Date.now()): boolean {
    const last = lastForced.get(userId);
    if (last !== undefined && now - last < FORCED_SYNC_COOLDOWN_MS) return false;
    lastForced.set(userId, now);
    if (lastForced.size > 5_000) {
        for (const [id, at] of lastForced) if (now - at >= FORCED_SYNC_COOLDOWN_MS) lastForced.delete(id);
    }
    return true;
}

/**
 * Paramètres > Profil: the member's own profile following their Discord account (pseudo, photo,
 * banner). Discord is only read; see lib/userDiscordSync.ts.
 */
export async function registerProfileSyncRoutes(app: FastifyInstance) {
    const state = async (userId: string) => {
        const [user, account, deps] = await Promise.all([
            prisma.user.findUnique({where: {id: userId}, select: SYNC_STATE}),
            discordAccountOf(userId),
            defaultDiscordDeps(),
        ]);
        return {
            linked: !!account,
            // Read with the member's own Discord sign-in, or else the association's bot
            available: canReadWithSignIn(account) || !!deps.token,
            enabled: !!user?.discordSync,
            syncedAt: user?.discordSyncedAt?.getTime() ?? null,
            error: user?.discordSyncError ?? null,
        };
    };

    app.get('/v1/profile/discord-sync', async (req, reply) => {
        const userId = await authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        return reply.send({success: true, ...await state(userId)});
    });

    app.put('/v1/profile/discord-sync', limitPerMinute(10), async (req, reply) => {
        const userId = await authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const parsed = z.object({enabled: z.boolean()}).strict().safeParse(req.body);
        if (!parsed.success) return reply.status(400).send({success: false, error: 'invalid_request'});
        const current = await state(userId);
        if (parsed.data.enabled && (!current.linked || !current.available)) {
            return reply.status(409).send({success: false, error: current.linked ? 'bot_not_configured' : 'discord_not_linked'});
        }
        await prisma.user.update({where: {id: userId}, data: {discordSync: parsed.data.enabled, discordSyncError: null}});
        // Turned on: the profile follows Discord at once
        if (parsed.data.enabled && mayForceSync(userId)) await syncUserFromDiscord(userId, {force: true});
        return reply.send({success: true, ...await state(userId)});
    });

    app.post('/v1/profile/discord-sync/now', limitPerMinute(5), async (req, reply) => {
        const userId = await authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const current = await state(userId);
        if (!current.enabled) return reply.status(409).send({success: false, error: 'not_enabled'});
        if (!mayForceSync(userId)) return reply.status(429).send({...current, success: false, error: 'too_soon'});
        await syncUserFromDiscord(userId, {force: true});
        return reply.send({success: true, ...await state(userId)});
    });
}
