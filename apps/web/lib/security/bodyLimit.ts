/*
 * Request bodies read with a ceiling. `req.text()`, `req.json()` and `req.formData()` hold the
 * whole body in memory before anything can measure it, and nothing in front of the web app (no
 * middleware, Traefik without a body limit) stops a body of several gigabytes, sent without a
 * Content-Length (chunked): a few such requests and the web process runs out of memory. Here the
 * declared length is refused at once when it is too big, and the body is counted as it arrives,
 * the stream cancelled as soon as it passes the limit.
 */

export class BodyTooLarge extends Error {
    constructor() {
        super("request body too large");
    }
}

/** The body, at most `maxBytes`, or BodyTooLarge */
export async function readBodyWithin(req: Request, maxBytes: number): Promise<Uint8Array> {
    const declared = Number(req.headers.get("content-length") || 0);
    if (declared > maxBytes) throw new BodyTooLarge();
    if (!req.body) return new Uint8Array(0);
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel().catch(() => undefined);
            throw new BodyTooLarge();
        }
        chunks.push(value);
    }
    const body = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return body;
}

/** The body as text, at most `maxBytes` */
export async function readTextWithin(req: Request, maxBytes: number): Promise<string> {
    return new TextDecoder().decode(await readBodyWithin(req, maxBytes));
}

/**
 * The same request with its body already read, at most `maxBytes`: what reads it next (a form, a
 * library) holds no more than that.
 */
export async function withBodyWithin(req: Request, maxBytes: number): Promise<Request> {
    if (req.method === "GET" || req.method === "HEAD") return req;
    const body = await readBodyWithin(req, maxBytes);
    const headers = new Headers(req.headers);
    headers.set("content-length", String(body.byteLength));
    headers.delete("transfer-encoding");
    return new Request(req.url, {method: req.method, headers, body: body as BodyInit, signal: req.signal});
}
