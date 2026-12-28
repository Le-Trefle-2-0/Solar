import {test} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import sharp from 'sharp';
import {memberAvatarUrl, publicApiUrl} from './memberAvatar.js';

process.env.ATTACHMENT_SECRET = 'test-secret';
const BASE = 'https://api.example.org';
const photo = async (r: number) =>
    `data:image/jpeg;base64,${(await sharp({create: {width: 600, height: 400, channels: 3, background: {r, g: 0, b: 0}}}).jpeg().toBuffer()).toString('base64')}`;

test('no address without a photo, or when Discord could not reach the API', async () => {
    const image = await photo(10);
    assert.equal(memberAvatarUrl('u1', null, BASE), null);
    assert.equal(memberAvatarUrl('u1', image, publicApiUrl('http://localhost:3001')), null);
    assert.equal(memberAvatarUrl('u1', 'https://elsewhere.example/p.png', BASE), null);
    assert.equal(memberAvatarUrl('u1', 'https://cdn.discordapp.com/avatars/1/a.png', null), 'https://cdn.discordapp.com/avatars/1/a.png');
});

test('the signed address serves the photo, small; not another member, a changed photo nor once expired', async () => {
    const {registerAvatarRoutes} = await import('../routes/v1/avatars.js');
    const image = await photo(10);
    let current: string | null = image;
    const app = Fastify();
    await registerAvatarRoutes(app, async () => current);
    const path = memberAvatarUrl('u1', image, BASE)!.slice(BASE.length);

    const res = await app.inject(path);
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['content-type'], 'image/png');
    const meta = await sharp(res.rawPayload).metadata();
    assert.deepEqual([meta.width, meta.height], [256, 256]);

    assert.equal((await app.inject('/v1/avatars/u1')).statusCode, 404);
    assert.equal((await app.inject(path.replace('/u1?', '/u2?'))).statusCode, 404);
    const old = memberAvatarUrl('u1', image, BASE, Date.now() - 48 * 3600_000)!.slice(BASE.length);
    assert.equal((await app.inject(old)).statusCode, 404);
    current = await photo(200);
    assert.equal((await app.inject(path)).statusCode, 404);
    current = null;
    assert.equal((await app.inject(path)).statusCode, 404);
});
