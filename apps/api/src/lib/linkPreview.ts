import sharp from 'sharp';
import {sniffImage} from './attachments.js';
import {publicFetch, type PublicFetchOptions} from './publicFetch.js';

/**
 * What a link shown in a team chat leads to: the page's own title, summary and picture (Open Graph, as
 * on Discord). The API reads the page, never the members' browsers: the site does not see who was
 * sent its link. The picture is re-encoded, small, and given inline. Kept in memory only.
 */
export interface LinkPreview {
    url: string;
    site: string;
    title: string;
    description: string | null;
    /** data: URL of a small WebP */
    image: string | null;
    imageWidth: number | null;
    imageHeight: number | null;
}

type FetchTest = Pick<PublicFetchOptions, 'allowAddress' | 'anyPort'>;

const TIMEOUT_MS = 7000;
const MAX_PAGE_BYTES = 1024 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
export const MAX_URL_LENGTH = 2048;

const NAMED: Record<string, string> = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', laquo: '«', raquo: '»', ndash: '–', mdash: '—',
    lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', acirc: 'â', ccedil: 'ç',
    ocirc: 'ô', ucirc: 'û', ugrave: 'ù', icirc: 'î', iuml: 'ï', euml: 'ë', Eacute: 'É', Agrave: 'À', oelig: 'œ', euro: '€', middot: '·',
};

export function decodeEntities(text: string): string {
    return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));/gi, (whole, hex, dec, name) => {
        if (name) return NAMED[name] ?? whole;
        const code = hex ? parseInt(hex, 16) : Number(dec);
        return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
    });
}

/** One line, without control characters, at most `max` long */
function tidy(text: string | undefined, max: number): string | null {
    const clean = decodeEntities(text ?? '').replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ').replace(/[\u202a-\u202e\u2066-\u2069]/g, '').trim();
    if (!clean) return null;
    return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

export interface PageMeta {
    title: string | null;
    description: string | null;
    site: string | null;
    image: string | null;
}

const MAX_TAG = 8192;

/** The page's head without its comments. Read in one pass, like the tags: a page made to be slow cannot hold the API. */
function headOf(html: string): string {
    const end = html.search(/<\/head|<body[\s>]/i);
    const head = end === -1 ? html : html.slice(0, end);
    let out = '';
    for (let at = 0; ;) {
        const open = head.indexOf('<!--', at);
        if (open === -1) return out + head.slice(at);
        out += head.slice(at, open);
        const close = head.indexOf('-->', open + 4);
        if (close === -1) return out;
        at = close + 3;
    }
}

/** Where a tag ends (its ">", those between quotes aside), or how far was read without finding it */
function tagEnd(text: string, from: number): {end: number; closed: boolean} {
    let quote = '';
    const limit = Math.min(text.length, from + MAX_TAG);
    for (let i = from; i < limit; i++) {
        const c = text[i];
        if (quote) {
            if (c === quote) quote = '';
        } else if (c === '"' || c === "'") quote = c;
        else if (c === '>') return {end: i, closed: true};
    }
    return {end: limit, closed: false};
}

/** The meta tags of a page's head */
export function parsePage(html: string, pageUrl: string): PageMeta {
    const head = headOf(html);
    // Same length as the text, so that positions match ("İ" grows in lower case)
    const lower = head.replace(/[A-Z]/g, c => c.toLowerCase());
    const metas = new Map<string, string>();
    for (let at = lower.indexOf('<meta'); at !== -1;) {
        const {end, closed} = tagEnd(head, at + 5);
        if (closed) {
            const attributes: Record<string, string> = Object.create(null);
            for (const m of head.slice(at + 5, end).matchAll(/(?<![a-z:-])([a-z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) attributes[m[1].toLowerCase()] ??= m[2] ?? m[3] ?? m[4] ?? '';
            const name = (attributes.property ?? attributes.name)?.toLowerCase();
            if (name && attributes.content?.trim() && !metas.has(name)) metas.set(name, attributes.content);
        }
        at = lower.indexOf('<meta', end);
    }
    const titleAt = lower.indexOf('<title');
    const titleTag = titleAt === -1 ? null : tagEnd(head, titleAt + 6);
    const title = titleTag?.closed ? head.slice(titleTag.end + 1, titleTag.end + 2000).split('<')[0] : undefined;
    const first = (...names: string[]) => names.map(n => metas.get(n)).find(Boolean);
    let image: string | null = null;
    const source = first('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src');
    if (source) {
        try {
            image = new URL(decodeEntities(source.trim()), pageUrl).toString();
        } catch {
            // Not an address: no picture
        }
    }
    return {
        title: tidy(first('og:title', 'twitter:title') ?? title, 200),
        description: tidy(first('og:description', 'twitter:description', 'description'), 300),
        site: tidy(first('og:site_name', 'application-name'), 60),
        image,
    };
}

export function pageText(body: Buffer, contentType: string): string {
    const declared = contentType.match(/charset=["']?([\w-]+)/)?.[1]
        ?? body.subarray(0, 2048).toString('latin1').match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1];
    try {
        return new TextDecoder(declared || 'utf-8').decode(body);
    } catch {
        return new TextDecoder().decode(body);
    }
}

async function smallImage(content: Buffer): Promise<Pick<LinkPreview, 'image' | 'imageWidth' | 'imageHeight'>> {
    // From its own bytes: never an SVG, which sharp would otherwise draw
    if (!sniffImage(content)) throw new Error('unsupported_type');
    const {data, info} = await sharp(content, {limitInputPixels: MAX_PIXELS})
        .rotate()
        .resize({width: 640, height: 640, fit: 'inside', withoutEnlargement: true})
        .webp({quality: 74})
        .toBuffer({resolveWithObject: true});
    // Tracking pixels and favicons are no preview
    if (info.width < 48 || info.height < 48) throw new Error('too_small');
    return {image: `data:image/webp;base64,${data.toString('base64')}`, imageWidth: info.width, imageHeight: info.height};
}

const NO_IMAGE = {image: null, imageWidth: null, imageHeight: null};

/** A Reddit post: its community, and where Reddit describes it (its pages are empty for servers) */
export function redditPost(address: string): {community: string; describedAt: string} | null {
    const url = new URL(address);
    if (!/^(?:(?:www|old|new|m)\.)?reddit\.com$/.test(url.hostname)) return null;
    const post = url.pathname.match(/^\/(r|user)\/([\w-]{2,30})\/comments\/[a-z0-9]+(?:\/[^/]*)?/i);
    if (!post) return null;
    return {
        community: `${post[1] === 'r' ? 'r' : 'u'}/${post[2]}`,
        describedAt: `https://www.reddit.com/oembed?url=${encodeURIComponent(`https://www.reddit.com${post[0]}/`)}`,
    };
}

export async function readLinkPreview(address: string, test: FetchTest = {}): Promise<LinkPreview | null> {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const reddit = redditPost(address);
    if (reddit) {
        const {body} = await publicFetch(reddit.describedAt, {accept: 'application/json', maxBytes: 100_000, signal, ...test});
        const {title} = JSON.parse(body.toString('utf8')) as {title?: unknown};
        const text = tidy(typeof title === 'string' ? title : undefined, 200);
        return text ? {url: address, site: `Reddit · ${reddit.community}`, title: text, description: null, ...NO_IMAGE} : null;
    }
    const page = await publicFetch(address, {accept: 'text/html,application/xhtml+xml,image/*;q=0.8', maxBytes: MAX_IMAGE_BYTES, signal, ...test});
    const host = new URL(page.url).hostname.replace(/^www\./, '');
    // A link straight to a picture
    if (page.contentType.startsWith('image/')) {
        const name = decodeURIComponentSafe(new URL(page.url).pathname.split('/').pop() ?? '') || host;
        return {url: address, site: host, title: tidy(name, 200) ?? host, description: null, ...await smallImage(page.body)};
    }
    if (!/^(?:text\/html|application\/xhtml\+xml)/.test(page.contentType)) return null;
    const meta = parsePage(pageText(page.body.subarray(0, MAX_PAGE_BYTES), page.contentType), page.url);
    if (!meta.title) return null;
    const picture = meta.image
        ? await publicFetch(meta.image, {accept: 'image/webp,image/png,image/jpeg,image/gif', maxBytes: MAX_IMAGE_BYTES, signal, ...test})
            .then(r => smallImage(r.body)).catch(() => NO_IMAGE)
        : NO_IMAGE;
    // Only the site's name ("Reddit"): says nothing the link does not
    if (!meta.description && !picture.image && host.includes(meta.title.toLowerCase())) return null;
    const description = meta.description === meta.title ? null : meta.description;
    return {url: address, site: meta.site ?? host, title: meta.title, description, ...picture};
}

function decodeURIComponentSafe(text: string): string {
    try {
        return decodeURIComponent(text);
    } catch {
        return text;
    }
}

const FOUND_MS = 6 * 3600_000;
/** A page without preview, or that did not answer: tried again after a while */
const NOTHING_MS = 10 * 60_000;
const MAX_KEPT = 200;
const MAX_AT_ONCE = 6;

/** Previews kept a few hours; asked for by several members at once, a page is read once. */
export function previewCache(read: (url: string) => Promise<LinkPreview | null>, now = Date.now) {
    const kept = new Map<string, {until: number; preview: LinkPreview | null}>();
    const reading = new Map<string, Promise<LinkPreview | null>>();
    const waiting: (() => void)[] = [];
    let running = 0;

    const run = async (url: string) => {
        if (running >= MAX_AT_ONCE) await new Promise<void>(resolve => waiting.push(resolve));
        else running++;
        try {
            return await read(url).catch(() => null);
        } finally {
            // Its place goes straight to the next one waiting
            const next = waiting.shift();
            if (next) next();
            else running--;
        }
    };

    return (url: string): Promise<LinkPreview | null> => {
        const known = kept.get(url);
        if (known && known.until > now()) return Promise.resolve(known.preview);
        const current = reading.get(url);
        if (current) return current;
        const promise = run(url).then(preview => {
            kept.delete(url);
            kept.set(url, {until: now() + (preview ? FOUND_MS : NOTHING_MS), preview});
            if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value!);
            return preview;
        }).finally(() => reading.delete(url));
        reading.set(url, promise);
        return promise;
    };
}
