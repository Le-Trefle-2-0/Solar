"use client";

import {useEffect, useState} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {Loader2} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {finishDiscordWelcomeAction} from "@/app/actions/discord-welcome";
import {apiFetch} from "@/lib/api";
import {authClient} from "@/lib/auth-client";
import {discordErrorMessage} from "@/lib/authErrors";

export function DiscordWelcomeDone() {
    const router = useRouter();
    const [state, setState] = useState<"checking" | "done" | "missing" | "signed-out">("checking");
    /** Why Discord did not come, when Better Auth said (?error=) */
    const [reason, setReason] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        const error = new URLSearchParams(window.location.search).get("error");
        void finishDiscordWelcomeAction().then(async res => {
            if (res.linked) {
                // Welcomed with Discord: the profile follows it from the start (pseudo, photo,
                // banner), which they can stop in Paramètres > Profil. Never blocks the welcome.
                await apiFetch("/v1/profile/discord-sync", {method: "PUT", body: JSON.stringify({enabled: true})})
                    .catch(() => undefined);
                setState("done");
                setTimeout(() => router.replace("/app"), 1500);
                return;
            }
            setReason(error ? discordErrorMessage(error) : null);
            setState(res.signedIn ? "missing" : "signed-out");
        }, () => setState("missing"));
    }, [router]);

    const retry = async () => {
        setBusy(true);
        const {error} = await authClient.linkSocial({
            provider: "discord",
            callbackURL: "/auth/discord-welcome",
            errorCallbackURL: "/auth/discord-welcome",
        });
        if (error) {
            setBusy(false);
            // Discord is linked only from a recent sign-in (lib/security/accountGuards.ts)
            toast.error(error.code === "SESSION_NOT_FRESH"
                ? "Par sécurité, reconnectez-vous, puis associez Discord depuis Paramètres › Connexion."
                : "Discord n'a pas pu être ouvert. Réessayez dans un instant.");
        }
    };

    return (
        <main className="flex min-h-svh items-center justify-center p-4">
            <Card className="w-full max-w-md">
                <CardHeader>
                    <CardTitle>{state === "missing" || state === "signed-out" ? "Discord n'est pas associé" : "Bienvenue sur Solar"}</CardTitle>
                    <CardDescription>
                        {state === "checking" && "Association de votre compte Discord…"}
                        {state === "done" && "Votre compte se connecte désormais avec Discord, et votre pseudo et votre photo suivent votre profil Discord. Vous allez être redirigé."}
                        {state === "missing" && (
                            <>
                                {reason ?? "La connexion à Discord n'a pas abouti."} Vous êtes bien connecté·e à Solar :
                                réessayez avec Discord, ou choisissez plutôt un mot de passe.
                            </>
                        )}
                        {state === "signed-out" && "Votre session a pris fin. Demandez un lien avec « Mot de passe oublié » pour choisir un mot de passe."}
                    </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                    {state === "checking" && <Loader2 className="h-5 w-5 animate-spin" aria-hidden/>}
                    {state === "missing" && (
                        <>
                            <Button onClick={() => void retry()} disabled={busy} className="gap-2 bg-[#5865F2] text-white hover:bg-[#4752c4]">
                                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden/>}
                                Réessayer avec Discord
                            </Button>
                            <Button asChild variant="outline"><Link href="/app/settings?section=account">Choisir un mot de passe</Link></Button>
                        </>
                    )}
                    {state === "signed-out" && (
                        <Button asChild variant="outline"><Link href="/auth/forgot-password">Mot de passe oublié</Link></Button>
                    )}
                </CardContent>
            </Card>
        </main>
    );
}
