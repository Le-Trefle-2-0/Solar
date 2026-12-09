import type {Metadata} from "next";
import ActivityApp from "@/components/discord-activity/activity-app";

/**
 * The écoute inside Discord (Discord Activity). Discord serves it from
 * https://<application id>.discordsays.com through its proxy (URL mappings in Discord's developer
 * portal: see the README, « Bot Discord »). ?preview=welcome|closed|waiting|chat|ended|error shows
 * each screen with sample data, outside Discord.
 */

export const metadata: Metadata = {
    title: "Le Trèfle 2.0 · Écoute",
    robots: {index: false, follow: false},
};

export default async function DiscordActivityPage({searchParams}: {searchParams: Promise<Record<string, string | string[] | undefined>>}) {
    const {preview} = await searchParams;
    return (
        <>
            {/* The frame is the Activity: the page behind it never shows nor scrolls (a white band on a phone) */}
            <style>{"html,body{background:#16181b;overscroll-behavior:none;overflow:hidden}"}</style>
            <ActivityApp preview={typeof preview === "string" ? preview : null}/>
        </>
    );
}
