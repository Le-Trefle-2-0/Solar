import type {FastifyInstance} from 'fastify';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';

/**
 * A member's own interface choices (e.g. the layout of Suivi de permanence): read and written by
 * that member only, never anyone else's, the same on every device they sign in on. Only the keys
 * below, each a small JSON value the interface checks again when it reads it.
 */

/** live_layout: Suivi de permanence's widgets; live_notes: the referent's own notes for the permanence;
 *  emoji_usage: the emoji they use most (counts only, no message) */
export const PREFERENCE_KEYS = ['live_layout', 'live_notes', 'emoji_usage'] as const;
export type PreferenceKey = typeof PREFERENCE_KEYS[number];
export const MAX_PREFERENCE_BYTES = 8 * 1024;

const isKey = (key: string): key is PreferenceKey => (PREFERENCE_KEYS as readonly string[]).includes(key);

export interface PreferencesDeps {
    authenticate: (req: any) => Promise<string | null | undefined>;
    read: (userId: string, key: PreferenceKey) => Promise<unknown | null>;
    write: (userId: string, key: PreferenceKey, value: unknown) => Promise<void>;
    remove: (userId: string, key: PreferenceKey) => Promise<void>;
}

const defaultDeps: PreferencesDeps = {
    authenticate,
    read: async (userId, key) => (await prisma.userPreference.findUnique({where: {userId_key: {userId, key}}}))?.value ?? null,
    write: async (userId, key, value) => {
        const json = value as object;
        await prisma.userPreference.upsert({
            where: {userId_key: {userId, key}},
            update: {value: json},
            create: {userId, key, value: json},
        });
    },
    remove: async (userId, key) => {
        await prisma.userPreference.deleteMany({where: {userId, key}});
    },
};

export async function registerPreferencesRoutes(app: FastifyInstance, deps: PreferencesDeps = defaultDeps) {
    // GET /v1/me/preferences/:key → {value} (null: the defaults)
    app.get('/v1/me/preferences/:key', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send({error: 'unauthorized'});
        const {key} = req.params as {key: string};
        if (!isKey(key)) return reply.status(404).send({error: 'unknown_preference'});
        return reply.send({value: await deps.read(userId, key)});
    });

    // PUT /v1/me/preferences/:key {value}: an object, 8 KB at most; null goes back to the defaults
    app.put('/v1/me/preferences/:key', {bodyLimit: MAX_PREFERENCE_BYTES * 2}, async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send({error: 'unauthorized'});
        const {key} = req.params as {key: string};
        if (!isKey(key)) return reply.status(404).send({error: 'unknown_preference'});
        const value = (req.body as {value?: unknown} | undefined)?.value;
        if (value === null) {
            await deps.remove(userId, key);
            return reply.send({value: null});
        }
        if (!value || typeof value !== 'object' || Array.isArray(value)) return reply.status(400).send({error: 'invalid_value'});
        if (Buffer.byteLength(JSON.stringify(value), 'utf8') > MAX_PREFERENCE_BYTES) return reply.status(413).send({error: 'too_large'});
        await deps.write(userId, key, value);
        return reply.send({value});
    });
}
