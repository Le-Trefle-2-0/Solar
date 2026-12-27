/**
 * The card Discord shows for a link, with its buttons (« component embeds »,
 * https://docs.discord.com/developers/link-previews/component-embeds). Each page points to its own with
 * <link rel="discord:component-embed"> (lib/metadata.ts); the other apps, and Discord when it cannot
 * use the card, read the page's Open Graph tags.
 *
 * Discord reports no error and silently falls back: the limits below are checked by the tests.
 */

import {escapeDiscord} from "@/lib/share/text";
import type {ShareButton} from "@/lib/share/pages";

export const DISCORD_CARD_MAX_BYTES = 3000;
export const DISCORD_CARD_TYPE = "application/vnd.discord.component-embed+json";
const GREEN = 0x8cc088;

export interface DiscordCard {
    title: string;
    description: string;
    /** The page itself, opened by the title; none for a page whose address is personal */
    href?: string;
    image: {url: string; alt: string};
    note?: string;
    buttons?: ShareButton[];
}

export const siteUrl = (href: string) =>
    new URL(href, process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").toString();

export function discordCard({title, description, href, image, note, buttons = []}: DiscordCard) {
    const heading = escapeDiscord(title);
    return {
        component: {
            type: 17,
            accent_color: GREEN,
            components: [
                {type: 10, content: `## ${href ? `[${heading}](${siteUrl(href)})` : heading}`},
                {type: 12, items: [{media: {url: siteUrl(image.url)}, description: image.alt.slice(0, 1024)}]},
                {type: 10, content: escapeDiscord(description) + (note ? `\n-# ${escapeDiscord(note)}` : "")},
                ...(buttons.length ? [{
                    type: 1,
                    components: buttons.map(b => ({
                        type: 2,
                        style: 5,
                        label: b.label,
                        url: siteUrl(b.href),
                        ...(b.emoji ? {emoji: {name: b.emoji}} : {}),
                    })),
                }] : []),
            ],
        },
    };
}

export function discordCardResponse(card: DiscordCard, cache = "public, max-age=3600"): Response {
    return new Response(JSON.stringify(discordCard(card)), {
        headers: {"content-type": DISCORD_CARD_TYPE, "cache-control": cache, "x-robots-tag": "noindex"},
    });
}
