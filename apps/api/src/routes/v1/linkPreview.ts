import type {FastifyInstance} from 'fastify';
import {authenticate} from '../../auth.js';
import {type LinkPreview, MAX_URL_LENGTH, previewCache, readLinkPreview} from '../../lib/linkPreview.js';
import {checkedUrl} from '../../lib/publicFetch.js';
import {limitPerMinute} from '../../lib/rateLimit.js';

export interface LinkPreviewDeps {
    authenticate: (req: any) => Promise<string | null | undefined>;
    preview: (url: string) => Promise<LinkPreview | null>;
}

const defaultDeps: LinkPreviewDeps = {authenticate, preview: previewCache(url => readLinkPreview(url))};

export async function registerLinkPreviewRoutes(app: FastifyInstance, deps: LinkPreviewDeps = defaultDeps) {
    // POST /v1/link-preview {url} → {preview} (null: nothing to show). A POST, so that a link sent in a
    // private conversation is not written in the request log
    app.post('/v1/link-preview', limitPerMinute(90), async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send({error: 'unauthorized'});
        const url = (req.body as {url?: unknown} | undefined)?.url;
        if (typeof url !== 'string' || url.length > MAX_URL_LENGTH) return reply.status(400).send({error: 'invalid_url'});
        let address: URL;
        try {
            address = checkedUrl(url);
        } catch {
            return reply.status(400).send({error: 'invalid_url'});
        }
        address.hash = '';
        return reply.send({preview: await deps.preview(address.toString())});
    });
}
