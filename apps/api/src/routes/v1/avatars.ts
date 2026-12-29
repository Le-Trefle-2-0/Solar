import type {FastifyInstance} from 'fastify';
import {prisma} from '../../prisma.js';
import {avatarVersion, isValidAvatarLink, renderAvatar} from '../../lib/memberAvatar.js';
import {limitPerMinute} from '../../lib/rateLimit.js';

const imageOf = async (id: string) => (await prisma.user.findUnique({where: {id}, select: {image: true}}))?.image ?? null;

/** A member's photo at its signed address (no sign-in: Discord reads it, see lib/memberAvatar.ts) */
export async function registerAvatarRoutes(app: FastifyInstance, readImage: (id: string) => Promise<string | null> = imageOf) {
    app.get('/v1/avatars/:id', limitPerMinute(120), async (req, reply) => {
        const {id} = req.params as {id: string};
        const {v, e, s} = req.query as {v?: string; e?: string; s?: string};
        if (!isValidAvatarLink(id, v, e, s)) return reply.status(404).send({error: 'not_found'});
        const image = await readImage(id);
        // Changed or removed since: the former address stops working
        const content = image && avatarVersion(image) === v ? await renderAvatar(image) : null;
        if (!content) return reply.status(404).send({error: 'not_found'});
        return reply
            .header('Content-Type', 'image/png')
            .header('Cache-Control', `private, max-age=${Math.max(0, Number(e) - Math.floor(Date.now() / 1000))}, immutable`)
            .header('X-Content-Type-Options', 'nosniff')
            .header('Content-Security-Policy', "default-src 'none'; sandbox")
            .send(content);
    });
}
