import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {defaultDiscordDeps} from '../../lib/discordProfiles.js';
import {discordAccountOf, SYNC_STATE, syncUserFromDiscord} from '../../lib/userDiscordSync.js';
import {canReadWithSignIn} from '../../lib/discordOAuth.js';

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

    app.put('/v1/profile/discord-sync', async (req, reply) => {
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
        if (parsed.data.enabled) await syncUserFromDiscord(userId, {force: true});
        return reply.send({success: true, ...await state(userId)});
    });

    app.post('/v1/profile/discord-sync/now', async (req, reply) => {
        const userId = await authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const current = await state(userId);
        if (!current.enabled) return reply.status(409).send({success: false, error: 'not_enabled'});
        await syncUserFromDiscord(userId, {force: true});
        return reply.send({success: true, ...await state(userId)});
    });
}
