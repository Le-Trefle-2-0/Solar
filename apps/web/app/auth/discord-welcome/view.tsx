"use client";

import {useEffect, useState} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {Loader2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {finishDiscordWelcomeAction} from "@/app/actions/discord-welcome";
import {apiFetch} from "@/lib/api";

export function DiscordWelcomeDone() {
    const router = useRouter();
    const [state, setState] = useState<"checking" | "done" | "missing">("checking");

    useEffect(() => {
        void finishDiscordWelcomeAction().then(async res => {
            if (res.linked) {
                // Welcomed with Discord: the profile follows it from the start (pseudo, photo,
                // banner), which they can stop in Paramètres > Profil. Never blocks the welcome.
                await apiFetch("/v1/profile/discord-sync", {method: "PUT", body: JSON.stringify({enabled: true})})
                    .catch(() => undefined);
            }
            setState(res.linked ? "done" : "missing");
            if (res.linked) setTimeout(() => router.replace("/app"), 1500);
        }, () => setState("missing"));
    }, [router]);

    return (
        <main className="flex min-h-svh items-center justify-center p-4">
            <Card className="w-full max-w-md">
                <CardHeader>
                    <CardTitle>{state === "missing" ? "Discord n'est pas associé" : "Bienvenue sur Solar"}</CardTitle>
                    <CardDescription>
                        {state === "checking" && "Association de votre compte Discord…"}
                        {state === "done" && "Votre compte se connecte désormais avec Discord, et votre pseudo et votre photo suivent votre profil Discord. Vous allez être redirigé."}
                        {state === "missing" && "La connexion à Discord n'a pas abouti. Vous pouvez réessayer depuis Paramètres > Comptes associés, ou choisir un mot de passe avec « Mot de passe oublié »."}
                    </CardDescription>
                </CardHeader>
                <CardContent className="flex gap-2">
                    {state === "checking" && <Loader2 className="h-5 w-5 animate-spin" aria-hidden/>}
                    {state === "missing" && (
                        <>
                            <Button asChild><Link href="/app/settings?section=profile">Paramètres</Link></Button>
                            <Button asChild variant="outline"><Link href="/auth/forgot-password">Mot de passe oublié</Link></Button>
                        </>
                    )}
                </CardContent>
            </Card>
        </main>
    );
}
