import assert from 'node:assert/strict';
import http from 'node:http';
import type {AddressInfo} from 'node:net';
import {after, before, test} from 'node:test';
import {gzipSync} from 'node:zlib';
import Fastify from 'fastify';
import sharp from 'sharp';
import {decodeEntities, type LinkPreview, pageText, parsePage, previewCache, readLinkPreview, redditPost} from './linkPreview.js';
import {checkedUrl, isPublicAddress, publicFetch} from './publicFetch.js';
import {registerLinkPreviewRoutes} from '../routes/v1/linkPreview.js';

let server: http.Server;
let base = '';
let hits = 0;
const TEST = {allowAddress: () => true, anyPort: true};
const options = (extra = {}) => ({accept: '*/*', maxBytes: 1000, signal: AbortSignal.timeout(3000), ...extra});

before(async () => {
    const png = await sharp({create: {width: 1200, height: 600, channels: 3, background: '#8cc088'}}).png().toBuffer();
    server = http.createServer((req, res) => {
        hits++;
        const html = (body: string) => res.setHeader('content-type', 'text/html; charset=utf-8').end(body);
        if (req.url === '/page') return html('<head><title>Repli</title><meta property="og:title" content="L&#39;aide &amp; vous"><meta content="Un résumé" name="description"><meta property="og:image" content="/image.png"></head>');
        if (req.url === '/image.png') return res.setHeader('content-type', 'image/png').end(png);
        if (req.url === '/svg') return html('<title>Dessin</title><meta property="og:image" content="/dessin.svg">');
        if (req.url === '/dessin.svg') return res.setHeader('content-type', 'image/svg+xml').end('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"/>');
        if (req.url === '/gzip') return res.setHeader('content-type', 'text/html').setHeader('content-encoding', 'gzip').end(gzipSync('<title>Compressé</title>'));
        if (req.url === '/bomb') return res.setHeader('content-type', 'text/html').setHeader('content-encoding', 'gzip').end(gzipSync(Buffer.alloc(20_000_000)));
        if (req.url === '/loop') return res.writeHead(302, {location: '/loop'}).end();
        if (req.url === '/inside') return res.writeHead(302, {location: 'http://169.254.169.254/latest/meta-data'}).end();
        if (req.url === '/file') return res.setHeader('content-type', 'application/zip').end('zip');
        res.writeHead(404).end();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

test('only public addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255',
        '::1', '::', '::ffff:127.0.0.1', '::ffff:8.8.8.8', 'fe80::1', 'fd00::1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001::1', 'nope'])
        assert.equal(isPublicAddress(ip), false, ip);
    for (const ip of ['8.8.8.8', '151.101.1.140', '172.32.0.1', '2a04:4e42::396', '2606:4700::1111']) assert.equal(isPublicAddress(ip), true, ip);
});

test('refused before any connection: other protocols, ports, credentials', () => {
    for (const url of ['file:///etc/hosts', 'ftp://example.org', 'http://example.org:3306/', 'https://user:pw@example.org/', 'rien']) assert.throws(() => checkedUrl(url), url);
});

test('this machine is never reached: by address, name, disguised address or redirect', async () => {
    const before = hits;
    for (const url of [base, base.replace('127.0.0.1', 'localhost'), base.replace('127.0.0.1', '2130706433'), base.replace('127.0.0.1', '[::ffff:7f00:1]')])
        await assert.rejects(publicFetch(url, options({anyPort: true})), /address/, url);
    assert.equal(hits, before);
    // The first page is allowed for the test, what it redirects to is not
    await assert.rejects(publicFetch(`${base}/inside`, options({anyPort: true, allowAddress: (ip: string) => ip === '127.0.0.1'})), /address/);
});

test('too large (once decompressed), endless redirects, errors: refused', async () => {
    await assert.rejects(publicFetch(`${base}/bomb`, options(TEST)), /too_large/);
    await assert.rejects(publicFetch(`${base}/loop`, options(TEST)), /too_many_redirects/);
    await assert.rejects(publicFetch(`${base}/missing`, options(TEST)), /status_404/);
    assert.equal((await publicFetch(`${base}/bomb`, options({...TEST, truncate: true}))).body.length, 1000);
});

test('a page: its title, summary and picture, made small', async () => {
    const p = (await readLinkPreview(`${base}/page`, TEST))!;
    assert.equal(p.title, "L'aide & vous");
    assert.equal(p.description, 'Un résumé');
    assert.equal(p.site, '127.0.0.1');
    assert.match(p.image!, /^data:image\/webp;base64,/);
    assert.deepEqual([p.imageWidth, p.imageHeight], [640, 320]);
    assert.equal((await readLinkPreview(`${base}/gzip`, TEST))!.title, 'Compressé');
});

test('a link to a picture shows it; an SVG picture is left out; a file has no preview', async () => {
    assert.equal((await readLinkPreview(`${base}/image.png`, TEST))!.title, 'image.png');
    const svg = (await readLinkPreview(`${base}/svg`, TEST))!;
    assert.deepEqual([svg.title, svg.image], ['Dessin', null]);
    assert.equal(await readLinkPreview(`${base}/file`, TEST), null);
});

test('meta tags: any order and quotes, ">" inside, comments and body ignored', () => {
    const m = parsePage(`<head><!-- <meta property="og:title" content="non"> --><meta content='a > b' property='og:title'><meta property=og:site_name content=Site></head><body><meta property="og:description" content="non">`, 'https://x.org/a/');
    assert.deepEqual(m, {title: 'a > b', description: null, site: 'Site', image: null});
    assert.equal(parsePage('<meta property="og:image" content="b.png">', 'https://x.org/a/').image, 'https://x.org/a/b.png');
    assert.equal(parsePage(`<title>${'x'.repeat(500)}</title>`, 'https://x.org').title!.length, 200);
    // Never slow, whatever the page holds
    for (const hostile of ['<meta ', '<meta "', '<!--', '<title ', '<meta a', '</head ', '<meta content="', 'a=', '&#', '<meta ' + 'a'.repeat(8000) + '>']) {
        const start = Date.now();
        const page = hostile.repeat(Math.ceil(1_000_000 / hostile.length));
        parsePage(page, 'https://x.org');
        parsePage(`<title>${page}`, 'https://x.org');
        assert.ok(Date.now() - start < 1500, `${hostile.slice(0, 20)}: ${Date.now() - start} ms`);
    }
});

test('Reddit posts are described by Reddit itself', () => {
    const post = redditPost('https://www.reddit.com/r/discordapp/comments/1cmon3z/you_need/?tl=fr')!;
    assert.equal(post.community, 'r/discordapp');
    assert.equal(post.describedAt, 'https://www.reddit.com/oembed?url=https%3A%2F%2Fwww.reddit.com%2Fr%2Fdiscordapp%2Fcomments%2F1cmon3z%2Fyou_need%2F');
    for (const other of ['https://www.reddit.com/r/discordapp/', 'https://reddit.com.evil.org/r/a1/comments/b/c']) assert.equal(redditPost(other), null);
});

test('entities and older character sets', () => {
    assert.equal(decodeEntities('&eacute;&#233;&#xe9; &unknown; &#0;'), 'ééé &unknown; &#0;');
    assert.equal(pageText(Buffer.from('<meta charset="iso-8859-1"><title>caf\xe9', 'latin1'), 'text/html').endsWith('café'), true);
});

test('kept a while, read once for several members, failures tried again', async () => {
    let time = 0, reads = 0, answer: LinkPreview | null = null;
    const get = previewCache(async () => { reads++; return answer; }, () => time);
    assert.deepEqual(await Promise.all([get('a'), get('a')]), [null, null]);
    assert.equal(reads, 1);
    time = 11 * 60_000;
    answer = {url: 'a', site: 's', title: 't', description: null, image: null, imageWidth: null, imageHeight: null};
    assert.equal((await get('a'))?.title, 't');
    time += 3600_000;
    await get('a');
    assert.equal(reads, 2);
});

test('many at once: all answered, a few at a time', async () => {
    let now = 0, most = 0;
    const get = previewCache(async () => { most = Math.max(most, ++now); await new Promise(r => setTimeout(r, 5)); now--; return null; });
    await Promise.all(Array.from({length: 30}, (_, i) => get(String(i))));
    assert.equal(most, 6);
});

test('the route: signed in, a real address', async () => {
    const asked: string[] = [];
    const build = (as: string | null) => {
        const app = Fastify();
        void registerLinkPreviewRoutes(app, {authenticate: async () => as, preview: async url => { asked.push(url); return null; }});
        return app;
    };
    const post = (as: string | null, payload: object) => build(as).inject({method: 'POST', url: '/v1/link-preview', payload});
    assert.equal((await post(null, {url: 'https://example.org'})).statusCode, 401);
    for (const url of ['javascript:alert(1)', 'http://x:22/', 5, `https://x.org/${'a'.repeat(3000)}`]) assert.equal((await post('u1', {url})).statusCode, 400);
    assert.deepEqual((await post('u1', {url: 'https://example.org/a#b'})).json(), {preview: null});
    assert.deepEqual(asked, ['https://example.org/a']);
});
