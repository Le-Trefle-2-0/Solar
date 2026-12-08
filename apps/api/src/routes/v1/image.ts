import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {authenticate} from '../../auth.js';
import {isAllowedImage} from '../../lib/imageValidation.js';
import {limitPerMinute} from '../../lib/rateLimit.js';
import {getUserPermissions, hasPermission} from '../../lib/permissions.js';

/**
 * An image put in a newsletter by its editor. Only for those who write newsletters, and nothing is
 * stored: the editor keeps the checked data URL in the newsletter itself (the table this route used
 * to fill was never read, any signed-in account could fill it without end).
 */
export async function registerImageRoutes(app: FastifyInstance) {
    // A few images a minute, each at most MAX_IMAGE_BYTES (#262)
    app.post('/v1/image', {
        ...limitPerMinute(10),
        bodyLimit: 6 * 1024 * 1024,
        // The caller and their permission are checked from the headers before a body of up to 6 MiB is read
        onRequest: async (req, reply) => {
            const userId = await authenticate(req);
            if (!userId) return reply.status(401).send('unauthorized');
            if (!hasPermission(await getUserPermissions(userId), 'newsletters.manage')) return reply.status(403).send('forbidden');
        },
    }, async (req, reply) => {
        const bodySchema = z.object({
            image: z.string().refine(isAllowedImage, 'invalid_image')
        });
        const parsed = bodySchema.safeParse(req.body);
        if (!parsed.success) return reply.status(400).send({success: false, error: parsed.error.flatten()});
        return reply.send({success: true, image: {link: parsed.data.image}});
    });
}
