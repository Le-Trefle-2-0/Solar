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

/** Fields a member may keep following Discord or set by hand, and their column. */
const FIELD_COLUMNS = {name: 'discordSyncName', image: 'discordSyncImage', banner: 'discordSyncBanner'} as const;
type SyncField = keyof typeof FIELD_COLUMNS;

/**
 * The columns written when fields start following Discord again (true) or stop (false). Resynced
 * images lose their hash, so the next sync downloads them even if Discord's did not change.
 */
export function fieldSyncUpdate(fields: Partial<Record<SyncField, boolean>>) {
    const data: Record<string, boolean | null> = {};
    for (const [field, on] of Object.entries(fields) as [SyncField, boolean | undefined][]) {
        if (on === undefined) continue;
        data[FIELD_COLUMNS[field]] = on;
        if (on && field === 'image') data.discordAvatarHash = null;
        if (on && field === 'banner') data.discordBannerHash = null;
    }
    return data;
}

/**
 * Paramètres > Profil: the member's own profile following their Discord account (pseudo, photo,
 * banner), each field on its own. Discord is only read; see lib/userDiscordSync.ts.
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
            // Which fields follow Discord (false: set by hand, kept until resynced)
            fields: {name: user?.discordSyncName ?? true, image: user?.discordSyncImage ?? true, banner: user?.discordSyncBanner ?? true},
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
        // Turned on: the whole profile follows Discord, each field can be set by hand afterwards
        await prisma.user.update({
            where: {id: userId},
            data: {
                discordSync: parsed.data.enabled, discordSyncError: null,
                ...(parsed.data.enabled && !current.enabled ? fieldSyncUpdate({name: true, image: true, banner: true}) : {}),
            },
        });
        // Turned on: the profile follows Discord at once
        if (parsed.data.enabled && mayForceSync(userId)) await syncUserFromDiscord(userId, {force: true});
        return reply.send({success: true, ...await state(userId)});
    });

    // One field follows Discord again (« Resynchroniser », imported at once unless a sync just ran:
    // then at the next one) or stops following it, keeping its current value
    app.put('/v1/profile/discord-sync/fields', limitPerMinute(10), async (req, reply) => {
        const userId = await authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const parsed = z.object({name: z.boolean(), image: z.boolean(), banner: z.boolean()}).partial().strict()
            .refine(f => Object.keys(f).length > 0).safeParse(req.body);
        if (!parsed.success) return reply.status(400).send({success: false, error: 'invalid_request'});
        const current = await state(userId);
        if (!current.enabled) return reply.status(409).send({success: false, error: 'not_enabled'});
        await prisma.user.update({where: {id: userId}, data: fieldSyncUpdate(parsed.data)});
        const resync = Object.values(parsed.data).some(Boolean);
        let synced = false;
        if (resync && mayForceSync(userId)) {
            // Not forced: only the resynced images, whose hash was dropped, are downloaded
            await syncUserFromDiscord(userId);
            synced = true;
        }
        return reply.send({success: true, ...await state(userId), ...(resync ? {synced} : {})});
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
