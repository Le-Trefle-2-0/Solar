"use client";

import {type ReactNode, useSyncExternalStore} from "react";

/**
 * The écoute inside Discord (Discord Activity) is served at the root of Discord's relay
 * (`<application>.discordsays.com/?frame_id=…`): the browser shows "/", the site's home page.
 */
export function inDiscordActivity(): boolean {
    return window.location.hostname.endsWith(".discordsays.com")
        || new URLSearchParams(window.location.search).has("frame_id");
}

const never = () => () => undefined;

/**
 * What the public site adds to every page (chat widget, audience, Google Ads), left out of the écoute
 * inside Discord: it is the écoute already, and nothing there may be counted or sent elsewhere.
 * Rendered once in the browser only (none of it is in the server's HTML).
 */
export default function OutsideDiscordActivity({children}: { children: ReactNode }) {
    const outside = useSyncExternalStore(never, () => !inDiscordActivity(), () => false);
    return outside ? children : null;
}
