import {lookup as dnsLookup} from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import {BlockList, isIP} from 'node:net';
import type {Readable} from 'node:stream';
import {createBrotliDecompress, createGunzip, createInflate} from 'node:zlib';

/**
 * Reads an address a member typed (link previews), without letting it reach anything but the public
 * web: only http(s) on its usual ports, no credentials, and never an address of the server itself, of
 * its network or of a cloud's metadata service. The name is resolved and checked by the connection
 * itself, so it cannot change in between, and each redirect is checked again.
 */

const V4_PRIVATE = new BlockList();
for (const [net, prefix] of [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
    ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
    ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) V4_PRIVATE.addSubnet(net, prefix, 'ipv4');

/** The public range, minus documentation and the tunnels that carry an IPv4 address inside */
const V6_PUBLIC = new BlockList();
V6_PUBLIC.addSubnet('2000::', 3, 'ipv6');
const V6_EXCLUDED = new BlockList();
for (const [net, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) V6_EXCLUDED.addSubnet(net, prefix, 'ipv6');

export function isPublicAddress(ip: string): boolean {
    const family = isIP(ip);
    if (family === 4) return !V4_PRIVATE.check(ip, 'ipv4');
    if (family === 6) return V6_PUBLIC.check(ip, 'ipv6') && !V6_EXCLUDED.check(ip, 'ipv6');
    return false;
}

export class FetchRefused extends Error {}

export interface PublicFetchOptions {
    accept: string;
    maxBytes: number;
    /** Past maxBytes: keep the start (a page, whose head is enough) instead of refusing */
    truncate?: boolean;
    signal: AbortSignal;
    /** Tests only: their server is on this machine, on a port of its own */
    allowAddress?: (ip: string) => boolean;
    anyPort?: boolean;
}

export interface PublicResponse {
    url: string;
    contentType: string;
    body: Buffer;
}

const MAX_REDIRECTS = 4;
/** Generic: the sites read learn nothing of who asks */
const USER_AGENT = 'Mozilla/5.0 (compatible; LinkPreview/1.0)';

export function checkedUrl(value: string, anyPort = false): URL {
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        throw new FetchRefused('invalid_url');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new FetchRefused('protocol');
    if (url.username || url.password) throw new FetchRefused('credentials');
    // URL drops the protocol's own port: any left is unusual
    if (url.port && !anyPort) throw new FetchRefused('port');
    return url;
}

function requestOnce(url: URL, o: PublicFetchOptions): Promise<http.IncomingMessage> {
    const allowed = o.allowAddress ?? isPublicAddress;
    const literal = url.hostname.replace(/^\[|\]$/g, '');
    // An address written as such is connected to without any lookup
    if (isIP(literal) && !allowed(literal)) return Promise.reject(new FetchRefused('address'));
    return new Promise((resolve, reject) => {
        const req = (url.protocol === 'https:' ? https : http).get(url, {
            agent: false,
            signal: o.signal,
            headers: {'user-agent': USER_AGENT, accept: o.accept, 'accept-language': 'fr,en;q=0.7', 'accept-encoding': 'gzip, deflate, br'},
            lookup: (hostname, options, callback) => {
                dnsLookup(hostname, {family: options.family, hints: options.hints, all: true}, (error, addresses) => {
                    if (error) return callback(error, '', 0);
                    if (!addresses.length || !addresses.every(a => allowed(a.address))) return callback(new FetchRefused('address'), '', 0);
                    if (options.all) return callback(null, addresses);
                    callback(null, addresses[0].address, addresses[0].family);
                });
            },
        }, resolve);
        req.on('error', reject);
    });
}

function decoded(res: http.IncomingMessage): Readable {
    const encoding = (res.headers['content-encoding'] ?? '').toLowerCase();
    const decoder = encoding === 'gzip' || encoding === 'x-gzip' ? createGunzip() : encoding === 'br' ? createBrotliDecompress() : encoding === 'deflate' ? createInflate() : null;
    if (!decoder) return res;
    res.on('error', e => decoder.destroy(e));
    return res.pipe(decoder);
}

/** The body once decompressed, up to maxBytes: a small file that inflates into gigabytes stops there */
async function readBody(res: http.IncomingMessage, o: PublicFetchOptions): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let size = 0;
    try {
        for await (const chunk of decoded(res)) {
            size += (chunk as Buffer).length;
            if (size > o.maxBytes) {
                if (!o.truncate) throw new FetchRefused('too_large');
                chunks.push((chunk as Buffer).subarray(0, (chunk as Buffer).length - (size - o.maxBytes)));
                break;
            }
            chunks.push(chunk as Buffer);
        }
    } finally {
        res.destroy();
    }
    return Buffer.concat(chunks);
}

/** GET, following redirects. Throws when refused, unreachable, too long, or not a success. */
export async function publicFetch(address: string, o: PublicFetchOptions): Promise<PublicResponse> {
    let url = checkedUrl(address, o.anyPort);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const res = await requestOnce(url, o);
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
            res.destroy();
            url = checkedUrl(new URL(res.headers.location, url).toString(), o.anyPort);
            continue;
        }
        if (status < 200 || status >= 300) {
            res.destroy();
            throw new FetchRefused(`status_${status}`);
        }
        return {url: url.toString(), contentType: (res.headers['content-type'] ?? '').toLowerCase(), body: await readBody(res, o)};
    }
    throw new FetchRefused('too_many_redirects');
}
