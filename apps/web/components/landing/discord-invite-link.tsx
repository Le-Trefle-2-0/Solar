import type {ComponentProps} from "react";
import Link from "next/link";
import {DISCORD_INVITE_URL} from "@/lib/analytics/google-ads";

/**
 * The invitation to the association's Discord server, opened in a new tab. A click on it (as on
 * any link to this invitation on the public pages) is the Google Ads conversion "Clic Rejoindre
 * le Discord", sent by components/google-ads-tag.tsx: only with consent, nothing about the visitor.
 */
export function DiscordInviteLink(props: Omit<ComponentProps<typeof Link>, "href" | "target" | "rel">) {
    return <Link {...props} href={DISCORD_INVITE_URL} target="_blank" rel="noopener noreferrer"/>;
}
