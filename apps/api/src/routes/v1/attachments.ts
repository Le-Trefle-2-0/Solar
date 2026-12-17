import type {FastifyInstance} from 'fastify';
import multipart from '@fastify/multipart';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {
    AttachmentRefused,
    isValidAttachmentLink,
    MAX_ATTACHMENT_BYTES,
    processImage,
    storeAttachment,
    toAttachmentView,
} from '../../lib/attachments.js';

const HOUR = 3600_000;
/** Images a member may upload: a conversation's worth, never a disk filled by a loop */
const PER_HOUR = 40;
const PER_DAY = 150;

/**
 * Images in the chats (lib/attachments.ts): POST uploads one, before the message that carries it
 * is sent (POST /v1/messages, attachmentIds); GET serves one at its signed address.
 */
export async function registerAttachmentRoutes(app: FastifyInstance) {
    await app.register(async (scope) => {
        await scope.register(multipart, {limits: {fileSize: MAX_ATTACHMENT_BYTES, files: 1, fields: 2}});

        scope.post('/v1/attachments', async (req, reply) => {
            const userId = await authenticate(req);
            if (!userId) return reply.status(401).send({error: 'unauthorized'});

            const [lastHour, lastDay] = await Promise.all([
                prisma.messageAttachment.count({where: {uploadedById: userId, createdAt: {gt: new Date(Date.now() - HOUR)}}}),
                prisma.messageAttachment.count({where: {uploadedById: userId, createdAt: {gt: new Date(Date.now() - 24 * HOUR)}}}),
            ]);
            if (lastHour >= PER_HOUR || lastDay >= PER_DAY) return reply.status(429).send({error: 'too_many_uploads'});

            let file;
            try {
                file = await req.file();
            } catch {
                return reply.status(400).send({error: 'invalid_body'});
            }
            if (!file) return reply.status(400).send({error: 'no_file'});
            const buffer = await file.toBuffer().catch(() => null);
            if (!buffer || file.file.truncated) return reply.status(413).send({error: 'too_large'});

            try {
                const row = await storeAttachment(await processImage(buffer), file.filename, userId);
                return {attachment: toAttachmentView(row)};
            } catch (e) {
                if (e instanceof AttachmentRefused) {
                    return reply.status(e.code === 'too_large' ? 413 : 415).send({error: e.code});
                }
                req.log.error(e);
                return reply.status(500).send({error: 'upload_failed'});
            }
        });
    });

    // The image itself, at the signed address given with its message (no sign-in: <img>, the app, the bot)
    app.get('/v1/attachments/:id', async (req, reply) => {
        const {id} = req.params as {id: string};
        const {e, s} = req.query as {e?: string; s?: string};
        if (!isValidAttachmentLink(id, e, s)) return reply.status(404).send({error: 'not_found'});
        const row = await prisma.messageAttachment.findUnique({
            where: {id},
            select: {name: true, mime: true, messageId: true, file: {select: {content: true}}},
        });
        // Only once sent: an upload not sent yet is its author's alone (they see their preview locally)
        if (!row || row.messageId === null) return reply.status(404).send({error: 'not_found'});
        return reply
            .header('Content-Type', row.mime)
            .header('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(row.name)}`)
            .header('Cache-Control', `private, max-age=${Math.max(0, Number(e) - Math.floor(Date.now() / 1000))}, immutable`)
            .header('X-Content-Type-Options', 'nosniff')
            .header('Content-Security-Policy', "default-src 'none'; sandbox")
            .header('Cross-Origin-Resource-Policy', 'cross-origin')
            .send(Buffer.from(row.file.content));
    });
}
