"use client";

import {useSyncExternalStore} from "react";
import {Switch} from "@/components/ui/switch";
import {Label} from "@/components/ui/label";
import {AUDIENCE_OPTOUT_EVENT, audienceRefused, browserRefusesAudience, setAudienceRefused} from "@/lib/audience/optout";

function subscribe(onChange: () => void) {
    window.addEventListener(AUDIENCE_OPTOUT_EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => {
        window.removeEventListener(AUDIENCE_OPTOUT_EVENT, onChange);
        window.removeEventListener("storage", onChange);
    };
}

/** The privacy policy's switch: count my visits or not (Audience du site). */
export function AudienceOptOut() {
    const counted = useSyncExternalStore(subscribe, () => !audienceRefused(), () => true);
    const browser = useSyncExternalStore(subscribe, browserRefusesAudience, () => false);

    return (
        <div className="mb-6 rounded-lg border p-4">
            <div className="flex items-center justify-between gap-4">
                <Label htmlFor="audience-optout" className="text-base font-medium">
                    Compter mes visites dans les statistiques du site
                </Label>
                <Switch id="audience-optout" checked={counted} disabled={browser}
                        onCheckedChange={on => setAudienceRefused(!on)}/>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
                {browser
                    ? "Votre navigateur demande aux sites de ne pas suivre ses visites (Global Privacy Control ou Do Not Track) : elles ne sont pas comptées."
                    : counted
                        ? "Vos visites sont comptées, sans cookie et sans adresse IP. Désactivez pour qu'elles ne le soient plus sur ce navigateur."
                        : "Vos visites ne sont plus comptées sur ce navigateur. Ce choix est gardé dans votre navigateur."}
            </p>
        </div>
    );
}
