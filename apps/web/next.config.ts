import type {NextConfig} from "next";
import {config} from "dotenv";
import path from "path";
import {execSync} from "child_process";
import {version} from "./package.json";

// Load .env from project root
config({path: path.resolve(__dirname, "../../.env"), quiet: true});

/** The commit the site is built from, for the settings' "À propos" (empty outside a git checkout). */
function commit(): string {
    // Given by the deploy script (scripts/deploy): its release folders have no .git
    if (process.env.SOLAR_COMMIT) return process.env.SOLAR_COMMIT.slice(0, 7);
    try {
        return execSync("git rev-parse --short HEAD", {stdio: ["ignore", "pipe", "ignore"]}).toString().trim();
    } catch {
        return "";
    }
}

/** The programs that fetch a link's preview: Discord, X, WhatsApp and Signal, iMessage and Facebook, Slack, Telegram, LinkedIn, Teams, Mastodon, Bluesky */
const PREVIEW_BOTS = '.*(Discordbot|Twitterbot|WhatsApp|facebookexternalhit|Slackbot|TelegramBot|LinkedInBot|SkypeUriPreview|Mastodon|Bluesky|Cardyb).*';

const nextConfig: NextConfig = {
    /* config options here */
    images: {
        remotePatterns: [
            // GIFs: KLIPY's (static, static1, static2…), and those sent earlier from Tenor
            {
                protocol: "https",
                hostname: "**.klipy.com",
                pathname: "/**",
            },
            {
                protocol: "https",
                hostname: "media.tenor.com",
                pathname: "/**",
            },
            {
                // GIFs sent from Discord's picker (apps/bot/src/media.ts)
                protocol: "https",
                hostname: "*.giphy.com",
                pathname: "/media/**",
            },
            {
                protocol: "https",
                hostname: "cdn.discordapp.com",
                pathname: "/**",
            },
            {
                protocol: "http",
                hostname: "localhost",
                port: "7001",
                pathname: "/**",
            },
        ],
    },
    devIndicators: false,
    // Shown in Paramètres > À propos, and copied into bug reports
    env: {
        NEXT_PUBLIC_APP_VERSION: version,
        NEXT_PUBLIC_COMMIT: commit(),
        NEXT_PUBLIC_BUILD_TIME: new Date().toISOString(),
    },
    // Development only: a phone on the local network opens the site at the computer's address;
    // without this, Next.js withholds its scripts from it and pages never become interactive
    // and the écoute inside Discord, served by Discord's relay through a tunnel (README, « Écoute dans Discord »)
    allowedDevOrigins: ['192.168.1.37', '192.168.1.38', '*.discordsays.com', '*.trycloudflare.com'],
    async rewrites() {
        // Help during development: if the client accidentally connects to the web origin
        // for Socket.IO, proxy the polling endpoint to the WS service on :5000.
        // Note: This mainly helps with XHR polling; for full WS upgrade, prefer setting
        // NEXT_PUBLIC_WS_URL to the WS origin (e.g., http://localhost:5000).
        const wsOrigin = process.env.NEXT_PUBLIC_WS_URL || 'http://localhost:5000';
        const normalized = wsOrigin.startsWith('ws')
            ? wsOrigin.replace(/^ws/, 'http')
            : wsOrigin;
        return {
            // The écoute inside Discord: Discord opens the root of its relay, with these parameters, and the
            // relay maps it to the root of the site. Before the pages, since the home page answers at /
            beforeFiles: [
                {
                    source: '/',
                    has: [{type: 'query', key: 'frame_id'}, {type: 'query', key: 'instance_id'}],
                    destination: '/discord/activity',
                },
                // A link to Solar, shared: what fetches its preview is not signed in, and would only get the sign-in
                // page's. It gets a page that says which page this is, and nothing of what is in it (lib/share/pages.ts)
                ...['/app/:path*', '/settings/:path*'].map(source => ({
                    source,
                    has: [{type: 'header' as const, key: 'user-agent', value: PREVIEW_BOTS}],
                    destination: `/apercu/solar${source}`,
                })),
            ],
            afterFiles: [
                {
                    source: '/socket.io/:path*',
                    destination: `${normalized}/socket.io/:path*`,
                },
            ],
            fallback: [],
        };
    },
    // No CORS headers on /api: only Solar's own pages call it, from the same origin. "*" opened
    // every route (auth, files) to scripts of any other site.
};

export default nextConfig;