import {Metadata} from 'next'

interface MetadataProps {
    title?: string
    description?: string
    image?: string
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

export function constructMetadata({
                                      title = "Le Trèfle 2.0 - Services d'écoute et de soutien moral",
                                      description = "Le Trèfle 2.0 propose des services gratuits d'écoute anonyme et de soutien moral pour votre santé mentale.",
                                      image = "/logo.svg",
                                      noIndex = false,
                                      brand = 'trefle',
                                  }: MetadataProps = {}): Metadata {
    const seoEnabled = process.env.NEXT_PUBLIC_SEO_ENABLED === 'true'
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'

    const defaultTitle = "Le Trèfle 2.0 - Services d'écoute et de soutien moral"
    const fullTitle = title === defaultTitle ? title : `${title} | Le Trèfle 2.0`

    return {
        title: fullTitle,
        description,
        openGraph: {
            title: fullTitle,
            description,
            images: [
                {
                    url: image
                }
            ],
            type: 'website',
            siteName: 'Le Trèfle 2.0'
        },
        twitter: {
            card: "summary_large_image",
            title: fullTitle,
            description,
            images: [image],
            creator: "@letrefle"
        },
        icons: ICONS[brand],
        // Installing from Solar's pages installs Solar (app/solar.webmanifest)
        ...(brand === 'solar' ? {manifest: "/solar.webmanifest"} : {}),
        // Added to an iPhone or iPad's home screen: its own window, under its name
        appleWebApp: {
            capable: true,
            title: brand === 'solar' ? "Solar" : "Le Trèfle 2.0",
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
