import type {MetadataRoute} from "next";

/**
 * Solar's web app manifest, linked from Solar's pages only (lib/metadata.ts, brand "solar"): the
 * association's public pages are not Solar. Makes Solar installable as an app from the browser
 * (Chrome, Edge, Chromebooks, Android): its own window and icon, opening on the volunteers' space.
 * The installed app is the website itself, so it is always up to date.
 */
export function GET() {
    const manifest: MetadataRoute.Manifest = {
        id: "/app",
        name: "Solar - Le Trèfle 2.0",
        short_name: "Solar",
        description: "L'espace des bénévoles du Trèfle 2.0 : écoutes, permanences et planning.",
        start_url: "/app",
        scope: "/",
        display: "standalone",
        background_color: "#f6f6f6",
        theme_color: "#f6f6f6",
        lang: "fr",
        icons: [
            // Solar's own icons (public/solar), not the association's
            {src: "/solar/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any"},
            {src: "/solar/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any"},
            {src: "/solar/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable"},
        ],
    };
    return Response.json(manifest, {headers: {"Content-Type": "application/manifest+json"}});
}
