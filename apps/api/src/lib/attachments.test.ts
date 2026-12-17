import {test} from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {
    AttachmentRefused,
    attachmentName,
    attachmentPath,
    channelTakesAttachments,
    copyDiscordAttachments,
    isDiscordMediaUrl,
    isValidAttachmentLink,
    processImage,
    sniffImage,
} from './attachments.js';

const SECRET = 'test-secret';

test('an image is known from its bytes, never from its name', () => {
    assert.equal(sniffImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), 'image/png');
    assert.equal(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
    assert.equal(sniffImage(Buffer.from('GIF89a......')), 'image/gif');
    assert.equal(sniffImage(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), 'image/webp');
    assert.equal(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
    assert.equal(sniffImage(Buffer.from('%PDF-1.7')), null);
});

test('the name keeps what it says and takes the extension of what the file is', () => {
    assert.equal(attachmentName('photo vacances.JPEG', 'image/png'), 'photo vacances.png');
    assert.equal(attachmentName('../../etc/passwd', 'image/gif'), '.._.._etc_passwd.gif');
    assert.equal(attachmentName(null, 'image/webp'), 'image.webp');
});

test('re-encoding drops what an image carried besides the picture, and turns it upright', async () => {
    const withExif = await sharp({create: {width: 40, height: 20, channels: 3, background: '#c33'}})
        .withMetadata({orientation: 6, exif: {IFD0: {Make: 'Phone', Model: 'Secret'}}})
        .jpeg()
        .toBuffer();
    assert.ok(withExif.includes(Buffer.from('Secret')));
    const out = await processImage(withExif);
    assert.equal(out.mime, 'image/jpeg');
    assert.ok(!out.content.includes(Buffer.from('Secret')));
    // Orientation 6: shown turned a quarter, so 20 wide and 40 high
    assert.deepEqual([out.width, out.height], [20, 40]);
    assert.equal((await sharp(out.content).metadata()).orientation, undefined);
});

test('what is not an image is refused, whatever its type says', async () => {
    await assert.rejects(processImage(Buffer.from('<html><script>alert(1)</script>')), (e: unknown) => e instanceof AttachmentRefused && e.code === 'unsupported_type');
    // The first bytes of a PNG, and nothing that can be read after
    await assert.rejects(processImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])), (e: unknown) => e instanceof AttachmentRefused && e.code === 'not_an_image');
});

test('signed addresses: only the one given works, and only until it expires', () => {
    const now = Date.UTC(2026, 11, 18, 9);
    const path = attachmentPath('att1', now, SECRET);
    const url = new URL(path, 'https://api.example');
    const e = url.searchParams.get('e'), s = url.searchParams.get('s');
    assert.ok(isValidAttachmentLink('att1', e, s, now, SECRET));
    // Between 12 and 24 hours
    assert.ok(isValidAttachmentLink('att1', e, s, now + 12 * 3600_000, SECRET));
    assert.ok(!isValidAttachmentLink('att1', e, s, now + 25 * 3600_000, SECRET));
    assert.ok(!isValidAttachmentLink('att2', e, s, now, SECRET));
    assert.ok(!isValidAttachmentLink('att1', String(Number(e) + 3600), s, now, SECRET));
    assert.ok(!isValidAttachmentLink('att1', e, s, now, 'other-secret'));
    // The same address all through a half-day, for the browser's cache
    assert.equal(attachmentPath('att1', now + 3600_000, SECRET), path);
});

test('images go in the volunteers\' chats, permanences and direct conversations, never an écoute', () => {
    assert.ok(channelTakesAttachments('1', false, false));
    assert.ok(channelTakesAttachments('benevoles', false, false));
    assert.ok(channelTakesAttachments('dm-a-b', false, false));
    assert.ok(channelTakesAttachments('chan-perm', true, false));
    assert.ok(!channelTakesAttachments('chan-ticket', false, true));
    assert.ok(!channelTakesAttachments('chan-other', false, false));
});

test('only Discord\'s own addresses are downloaded from', () => {
    assert.ok(isDiscordMediaUrl('https://cdn.discordapp.com/attachments/1/2/a.png?ex=1'));
    assert.ok(isDiscordMediaUrl('https://media.discordapp.net/attachments/1/2/a.gif'));
    assert.ok(!isDiscordMediaUrl('http://cdn.discordapp.com/attachments/1/2/a.png'));
    assert.ok(!isDiscordMediaUrl('https://cdn.discordapp.com.evil.example/a.png'));
    assert.ok(!isDiscordMediaUrl('https://127.0.0.1/a.png'));
});

test('a Discord message\'s images are copied; the rest is kept as a link, or said refused', async () => {
    let n = 0;
    const ingest = async (url: string) => {
        if (url.endsWith('.pdf')) throw new AttachmentRefused('unsupported_type');
        return {id: `a${++n}`, name: 'x.png', mime: 'image/png', size: 1, width: 1, height: 1};
    };
    const files = [
        {url: 'https://cdn.discordapp.com/attachments/1/2/a.png', name: 'a.png'},
        {url: 'https://cdn.discordapp.com/attachments/1/2/doc.pdf', name: 'doc.pdf'},
        {url: 'https://evil.example/b.png', name: 'b.png'},
        ...[1, 2, 3, 4].map(i => ({url: `https://cdn.discordapp.com/attachments/1/2/${i}.png`, name: `${i}.png`})),
    ];
    const out = await copyDiscordAttachments(files, ingest);
    assert.deepEqual(out.ids, ['a1', 'a2', 'a3', 'a4']);
    assert.deepEqual(out.refused, [{name: 'doc.pdf', reason: 'unsupported_type'}, {name: '4.png', reason: 'too_many'}]);
    assert.deepEqual(out.links, ['https://cdn.discordapp.com/attachments/1/2/doc.pdf', 'https://cdn.discordapp.com/attachments/1/2/4.png']);
});
