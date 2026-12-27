import {Metadata} from 'next'
import {DISCORD_CARD_TYPE, siteUrl} from "@/lib/share/discord-card"
import {isShareKey, SHARE_PAGES} from "@/lib/share/pages"

interface MetadataProps {
    title?: string
    description?: string
    /** Once shared: the preview's text, picture and Discord card, by their name in lib/share/pages.ts */
    share?: string
    /** Once shared, for a page made from the database: the same, given here */
    preview?: {title: string; description: string; image: {url: string; alt: string; width?: number; height?: number}; card?: string}
    noIndex?: boolean
    /**
     * Whose icons: the association's public website (Le Trèfle 2.0, the default) or Solar, the
     * volunteers' app (its space, its sign-in, and the app installed from it).
     */
    brand?: 'trefle' | 'solar'
}

const ICONS = {
    trefle: {
        icon: "/favicon.ico",
        shortcut: "/favicon.ico",
        // iOS ignores SVG here: a PNG, for "Add to Home Screen"
        apple: "/icons/trefle-apple-touch-icon.png",
    },
    solar: {
        icon: [
            {url: "/solar/favicon.ico", sizes: "48x48"},
            {url: "/solar/favicon.svg", type: "image/svg+xml"},
        ],
        shortcut: "/solar/favicon.ico",
        apple: "/solar/apple-touch-icon.png",
    },
} satisfies Record<string, Metadata['icons']>

/** The preview of a page with fixed texts; without its card for a page that only borrows the site's */
function sharePreview(key: string, withCard: boolean): NonNullable<MetadataProps['preview']> {
    const page = SHARE_PAGES[isShareKey(key) ? key : "accueil"]
    return {
        title: page.title,
        description: page.description,
        image: {url: `/apercu/image/${key}.png?v=${process.env.NEXT_PUBLIC_APP_VERSION ?? ""}`, alt: page.headline.replace("\n", " "), width: 1200, height: 630},
        ...(withCard ? {card: `/apercu/carte/${key}.json`} : {}),
    }
}

export function constructMetadata({
                                      title = "Le Trèfle 2.0 - Services d'écoute et de soutien moral",
                                      description = "Le Trèfle 2.0 propose des services gratuits d'écoute anonyme et de soutien moral pour votre santé mentale.",
                                      share,
                                      preview,
                                      noIndex = false,
                                      brand = 'trefle',
                                  }: MetadataProps = {}): Metadata {
    const seoEnabled = process.env.NEXT_PUBLIC_SEO_ENABLED === 'true'
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'

    const defaultTitle = "Le Trèfle 2.0 - Services d'écoute et de soutien moral"
    const shared = preview ?? sharePreview(share ?? (brand === 'solar' ? "solar" : "accueil"), !!share || brand === 'solar')
    const siteName = brand === 'solar' ? "Solar" : "Le Trèfle 2.0"
    const fullTitle = title === defaultTitle ? title : `${title} | Le Trèfle 2.0`

    return {
        title: fullTitle,
        description,
        openGraph: {
            title: shared.title,
            description: shared.description,
            images: [shared.image],
            type: 'website',
            locale: 'fr_FR',
            siteName
        },
        twitter: {
            card: "summary_large_image",
            title: shared.title,
            description: shared.description,
            images: [{url: shared.image.url, alt: shared.image.alt}],
            creator: "@letrefle"
        },
        icons: {
            ...ICONS[brand],
            // Not an icon: the one place where Next.js writes a <link> of any kind, here Discord's card (lib/share/discord-card.ts)
            ...(shared.card ? {other: [{rel: "discord:component-embed", type: DISCORD_CARD_TYPE, url: siteUrl(shared.card)}]} : {}),
        },
        // Installing from Solar's pages installs Solar (app/solar.webmanifest)
        ...(brand === 'solar' ? {manifest: "/solar.webmanifest"} : {}),
        // Added to an iPhone or iPad's home screen: its own window, under its name
        appleWebApp: {
            capable: true,
            title: siteName,
            statusBarStyle: "default",
        },
        metadataBase: new URL(appUrl),
        ...((noIndex || !seoEnabled) ? {
            robots: {
                index: false,
                follow: false,
                googleBot: {
                    index: false,
                    follow: false,
                }
            }
        } : {
            robots: {
                index: true,
                follow: true,
            }
        })
    }
}
