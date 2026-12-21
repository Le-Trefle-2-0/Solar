import {test} from 'node:test';
import assert from 'node:assert/strict';
import {filesOf, gifFromEmbeds, gifOf, isGifUrl, looksLikeGifLink} from './media.js';

test('the GIF behind Tenor and Giphy media', () => {
    assert.equal(gifOf('https://media.tenor.com/x1ABCdefAAAPo/cat-dance.mp4'), 'https://media.tenor.com/x1ABCdefAAAAC/cat-dance.gif');
    assert.equal(gifOf('https://media.tenor.com/x1ABCdefAAAAe/cat-dance.png'), 'https://media.tenor.com/x1ABCdefAAAAC/cat-dance.gif');
    assert.equal(gifOf('https://media.giphy.com/media/v1.Y2lk/abc123XYZ/giphy.mp4'), 'https://media.giphy.com/media/abc123XYZ/giphy.gif');
    assert.equal(gifOf('https://media2.giphy.com/media/abc123XYZ/200w.webp'), 'https://media.giphy.com/media/abc123XYZ/giphy.gif');
    assert.equal(gifOf('https://static.klipy.com/ii/a/b/c/hello.gif'), 'https://static.klipy.com/ii/a/b/c/hello.gif');
    assert.equal(gifOf('https://evil.example/x1ABCdefAAAPo/a.mp4'), null);
    assert.equal(gifOf('http://media.tenor.com/x1ABCdefAAAPo/a.mp4'), null);
    assert.equal(gifOf(null), null);
});

test('a message that is only a GIF link becomes the GIF', () => {
    const embeds = [{url: 'https://tenor.com/view/cat-dance-gif-123', video: {url: 'https://media.tenor.com/x1ABCdefAAAPo/cat-dance.mp4'}, thumbnail: {url: 'https://media.tenor.com/x1ABCdefAAAAe/cat-dance.png'}}];
    assert.equal(gifFromEmbeds('https://tenor.com/view/cat-dance-gif-123', embeds), 'https://media.tenor.com/x1ABCdefAAAAC/cat-dance.gif');
    // Something said with it: the message stays as written
    assert.equal(gifFromEmbeds('regarde https://tenor.com/view/cat-dance-gif-123', embeds), null);
    // The embed of another link
    assert.equal(gifFromEmbeds('https://tenor.com/view/other-gif-9', embeds), null);
    assert.equal(gifFromEmbeds('https://static.klipy.com/ii/a/hello.gif', []), 'https://static.klipy.com/ii/a/hello.gif');
    assert.equal(gifFromEmbeds('https://tenor.com/view/cat-dance-gif-123', []), null);
});

test('GIF links and addresses are recognised', () => {
    assert.ok(looksLikeGifLink('https://tenor.com/view/cat-dance-gif-123'));
    assert.ok(looksLikeGifLink('https://giphy.com/gifs/abc'));
    assert.ok(!looksLikeGifLink('bonsoir https://tenor.com/view/cat'));
    assert.ok(isGifUrl('https://media.tenor.com/x1ABCdefAAAAC/cat-dance.gif'));
    assert.ok(!isGifUrl('https://media.tenor.com/x1ABCdefAAAAC/cat-dance.gif?x=<script>'));
});

test('a message\'s files: its attachments and its stickers, not the animated ones', () => {
    const files = filesOf({
        attachments: new Map([['1', {url: 'https://cdn.discordapp.com/attachments/1/2/a.png', name: 'a.png'}]]),
        stickers: new Map([
            ['2', {url: 'https://media.discordapp.net/stickers/2.png', name: 'Coucou', format: 1}],
            ['3', {url: 'https://media.discordapp.net/stickers/3.json', name: 'Lottie', format: 3}],
        ]),
    });
    assert.deepEqual(files, [
        {url: 'https://cdn.discordapp.com/attachments/1/2/a.png', name: 'a.png'},
        {url: 'https://media.discordapp.net/stickers/2.png', name: 'Coucou.png'},
    ]);
});
