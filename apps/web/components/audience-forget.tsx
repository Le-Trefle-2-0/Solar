"use client";

import {useEffect} from "react";
import {AUDIENCE_PULSE_ENDPOINT, AUDIENCE_VISIT_KEY} from "@/components/audience-tracker";

/**
 * Audience du site: in Solar, signed in. If this tab was counted as a visit of the public site just
 * before (the home page, then « Espace bénévole » and the sign-in), that visit was a member's: it is
 * erased from the statistics, its pages with it, and the tab forgets it. Renders nothing.
 */
export function AudienceForget() {
    useEffect(() => {
        let id: string | null = null;
        try {
            const saved = JSON.parse(window.sessionStorage.getItem(AUDIENCE_VISIT_KEY) ?? "null") as {id?: unknown} | null;
            if (saved && typeof saved.id === "string") id = saved.id;
            window.sessionStorage.removeItem(AUDIENCE_VISIT_KEY);
        } catch {
            return;
        }
        if (!id) return;
        // Same origin, with the session's cookie: the server checks it before erasing
        void fetch(AUDIENCE_PULSE_ENDPOINT, {
            method: "POST",
            body: JSON.stringify({k: "forget", v: id}),
            keepalive: true,
            headers: {"Content-Type": "text/plain"},
        }).catch(() => {});
    }, []);
    return null;
}
