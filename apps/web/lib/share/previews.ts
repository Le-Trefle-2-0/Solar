/** The previews of the pages made from the database: a recruitment, a product. Nothing here that their public page does not show. */

import {formatPrice} from "@/lib/shop";
import type {DiscordCard} from "@/lib/share/discord-card";
import {plainText, shorten} from "@/lib/share/text";

interface SharedRecruitment {id: string; title: string; description: string; shortDescription: string | null; enabled: boolean; updatedAt: Date}

export function recruitmentPreview(r: SharedRecruitment) {
    const base = `/apercu/poste/${encodeURIComponent(r.id)}`;
    return {
        title: `${shorten(r.title, 100)} - ${r.enabled ? "Devenir bénévole" : "Recrutement clos"}`,
        description: shorten(plainText(r.shortDescription || r.description), 280) || "Un poste de bénévole au Trèfle 2.0.",
        image: {url: `${base}/image.png?v=${r.updatedAt.getTime()}`, alt: `Poste de bénévole : ${r.title}`, width: 1200, height: 630},
        card: `${base}/carte.json`,
    };
}

export function recruitmentCard(r: SharedRecruitment): DiscordCard {
    const {title, description, image} = recruitmentPreview(r);
    const href = `/benevoles/${encodeURIComponent(r.id)}`;
    return {
        title, description, image, href,
        buttons: [
            r.enabled ? {label: "Postuler", href, emoji: "🍀"} : {label: "Être prévenu de la réouverture", href, emoji: "🔔"},
            {label: "Tous les postes", href: "/benevoles", emoji: "👀"},
        ],
    };
}

interface SharedProduct {slug: string; name: string; description: string; images: {fileId: string; alt: string}[]; variants: {priceCents: number; available: number | null}[]}

export function productPreview(p: SharedProduct) {
    const prices = p.variants.map(v => v.priceCents);
    const min = Math.min(...prices);
    const price = `${min === Math.max(...prices) ? "" : "À partir de "}${formatPrice(min)}`;
    const soldOut = p.variants.every(v => v.available !== null && v.available <= 0);
    const text = shorten(plainText(p.description), 240);
    return {
        title: shorten(p.name, 120),
        description: `${price}${soldOut ? " (épuisé)" : ""}${text ? `. ${text}` : ""}`,
        image: p.images[0]
            ? {url: `/api/boutique/images/${encodeURIComponent(p.images[0].fileId)}`, alt: p.images[0].alt}
            : {url: "/apercu/image/boutique.png", alt: p.name, width: 1200, height: 630},
        card: `/apercu/article/${encodeURIComponent(p.slug)}`,
    };
}

export function productCard(p: SharedProduct): DiscordCard {
    const {title, description, image} = productPreview(p);
    const href = `/boutique/${encodeURIComponent(p.slug)}`;
    return {
        title, description, image, href,
        note: "Chaque achat soutient l'écoute, gratuite et anonyme.",
        buttons: [{label: "Voir l'article", href, emoji: "👀"}, {label: "Toute la boutique", href: "/boutique", emoji: "🛍️"}],
    };
}
