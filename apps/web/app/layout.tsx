import type {Viewport} from "next"
import {Barlow_Condensed, Geist, Geist_Mono} from "next/font/google"
import type {ReactNode} from "react"

// The reading fonts of Paramètres > Accessibilité: declared here, only downloaded once chosen
import "@fontsource/atkinson-hyperlegible-next/400.css"
import "@fontsource/atkinson-hyperlegible-next/700.css"
import "@fontsource/opendyslexic/400.css"
import "@fontsource/opendyslexic/700.css"
import "./globals.css"

import {Providers} from "./providers"
import {constructMetadata} from "@/lib/metadata"
import ChatWidget from "@/components/chat-widget";
import OutsideDiscordActivity from "@/components/outside-discord-activity";
import prisma from "@/lib/prisma";
import AudienceTracker from "@/components/audience-tracker";
import GoogleAdsTag from "@/components/google-ads-tag";
import {SkipLink} from "@/components/skip-link";
import {ACCESSIBILITY_SCRIPT} from "@/lib/accessibility";
import {googleAdsBootScript} from "@/lib/analytics/google-ads";


const geistSans = Geist({
    variable: "--font-geist-sans",
    subsets: ["latin"]
})

const geistMono = Geist_Mono({
    variable: "--font-geist-mono",
    subsets: ["latin"]
})

const barlowCondensed = Barlow_Condensed({
    variable: "--font-barlow-condensed",
    subsets: ["latin"],
    weight: ["400", "500", "600", "700"]
})

export const metadata = constructMetadata()

export const viewport: Viewport = {
    initialScale: 1,
    viewportFit: "cover",
    width: "device-width",
    themeColor: [
        {media: "(prefers-color-scheme: light)", color: "#f6f6f6"},
        {media: "(prefers-color-scheme: dark)", color: "#202020"}
    ]
}

export default async function RootLayout({
                                       children
                                   }: Readonly<{
    children: ReactNode
}>) {
    let widgetEnabled = true;
    try {
        const widgetEnabledSetting = await prisma.settings.findUnique({
            where: {key: "widget_enabled"}
        });
        widgetEnabled = widgetEnabledSetting ? widgetEnabledSetting.value === "true" : true;
    } catch (e) {
        console.error("[Settings] Failed to fetch widget_enabled setting:", e);
    }

    return (
        <html lang="fr" suppressHydrationWarning>
        <body className={`${geistSans.variable} ${geistMono.variable} ${barlowCondensed.variable} antialiased`}
              suppressHydrationWarning>
        {/* The display preferences of this device, before the first paint (Paramètres > Accessibilité).
            A plain script at the start of the body, not next/script in the head: Discord's relay (the écoute inside
            Discord) adds its own script to the head and a nonce to every script, and React found neither there
            (hydration errors); the nonce is the one difference left, hence suppressHydrationWarning */}
        <script id="solar-accessibility" suppressHydrationWarning dangerouslySetInnerHTML={{__html: ACCESSIBILITY_SCRIPT}}/>
        {/* Google Ads in advanced consent mode: every consent denied, then gtag.js added to the head, on the public
            pages only and before React (lib/analytics/google-ads.ts). Same form as the script above, for the same reason */}
        {googleAdsBootScript() && (
            <script id="google-ads-boot" suppressHydrationWarning dangerouslySetInnerHTML={{__html: googleAdsBootScript()}}/>
        )}
        <SkipLink/>
        <Providers>
            <OutsideDiscordActivity>
                <AudienceTracker/>
                <GoogleAdsTag/>
            </OutsideDiscordActivity>
            <div className="flex min-h-svh flex-col">
                {children}
            </div>
            {widgetEnabled && <OutsideDiscordActivity><ChatWidget/></OutsideDiscordActivity>}
        </Providers>
        </body>
        </html>
    )
}