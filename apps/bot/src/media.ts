/**
 * Images and GIFs between Discord and Solar.
 *
 * - Files sent on Discord (pictures, stickers) go to Solar by their Discord address; Solar copies
 *   the images (Discord's addresses expire) after checking them, and refuses the rest.
 * - A GIF from Discord's picker is a link to a page (tenor.com/view/…) that Solar cannot show: its
 *   embed gives the GIF itself, which Solar shows as it shows the GIFs of its own picker.
 * - A GIF from Solar's picker is the address of the image: an embed shows it in private messages,
 *   and Discord shows it by itself in the bridged channel.
 */

/** A file of a Discord message: its address on Discord's servers, and its name */
export interface DiscordFile {
    url: string;
    name: string | null;
}

/** As Solar's chat shows them (apps/web/components/message.tsx): KLIPY, Tenor and Giphy GIFs */
export const GIF_URL = /^https:\/\/(?:static[0-9]?\.klipy\.com\/[A-Za-z0-9_/.-]+\.(?:gif|webp)|media\.tenor\.com\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.gif|media[0-9]?\.giphy\.com\/media\/[A-Za-z0-9]+\/giphy\.gif)$/;

export const isGifUrl = (text: string) => GIF_URL.test(text.trim());

/** A link alone in a message (what Discord's GIF picker sends) */
const LONE_LINK = /^<?(https?:\/\/\S+?)>?$/;

/**
 * The GIF behind an embed's media. Tenor names its formats by the end of the media id
 * (…AAAPo an MP4, …AAAAe a still image, …AAAAC the GIF); Giphy keeps its GIF next to its MP4.
 */
export function gifOf(mediaUrl: string | null | undefined): string | null {
    if (!mediaUrl) return null;
    if (isGifUrl(mediaUrl)) return mediaUrl;
    let url: URL;
    try {
        url = new URL(mediaUrl);
    } catch {
        return null;
    }
    if (url.protocol !== 'https:') return null;
    const tenor = url.hostname.match(/^(?:media|c)\.tenor\.com$/) && url.pathname.match(/^\/([A-Za-z0-9_-]{6,})\/([A-Za-z0-9_-]+)\.[a-z0-9]+$/);
    if (tenor) return `https://media.tenor.com/${tenor[1].slice(0, -5)}AAAAC/${tenor[2]}.gif`;
    const giphy = /^media[0-9]?\.giphy\.com$/.test(url.hostname) && url.pathname.match(/^\/media\/(?:v1\.[^/]+\/)?([A-Za-z0-9]+)\/[^/]+$/);
    if (giphy) return `https://media.giphy.com/media/${giphy[1]}/giphy.gif`;
    return null;
}

type EmbedLike = {
    url?: string | null;
    video?: {url?: string | null} | null;
    thumbnail?: {url?: string | null} | null;
    image?: {url?: string | null} | null;
};

/**
 * A message that is only a GIF link (Discord's picker): the GIF itself, from its embed; null when
 * the message says something else or its embed has no GIF Solar can show.
 */
export function gifFromEmbeds(content: string, embeds: readonly EmbedLike[]): string | null {
    const link = content.trim().match(LONE_LINK)?.[1];
    if (!link) return null;
    if (isGifUrl(link)) return link;
    for (const e of embeds) {
        if (e.url && e.url !== link) continue;
        for (const media of [e.video?.url, e.image?.url, e.thumbnail?.url]) {
            const gif = gifOf(media);
            if (gif) return gif;
        }
    }
    return null;
}

/** Discord's GIF picker links: their embed may come a moment after the message */
export const looksLikeGifLink = (content: string) => /^<?https:\/\/(?:www\.)?(?:tenor\.com|giphy\.com|klipy\.com)\/\S+>?$/.test(content.trim());

type MessageLike = {
    attachments: {values(): Iterable<{url: string; name: string | null}>};
    stickers: {values(): Iterable<{url: string; name: string; format: number}>};
};

/** Lottie stickers are animations Solar cannot show; the others are PNG, APNG or GIF images */
const LOTTIE = 3;

/** The files of a message, its stickers included */
export function filesOf(message: MessageLike): DiscordFile[] {
    return [
        ...[...message.attachments.values()].map(a => ({url: a.url, name: a.name})),
        ...[...message.stickers.values()].filter(s => s.format !== LOTTIE).map(s => ({url: s.url, name: `${s.name}.png`})),
    ];
}
