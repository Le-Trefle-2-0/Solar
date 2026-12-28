"use client";

import {useEffect, useState} from "react";
import {Loader2} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {authClient} from "@/lib/auth-client";
import {beginDiscordWelcomeAction, invitationForTokenAction} from "@/app/actions/discord-welcome";
import {errorText} from "@/lib/error-text";

/** A long random password, never shown: it only opens the first session before Discord is linked. */
function throwawayPassword(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, "x");
}

/**
 * On the page an invitation's link opens: welcomed with Discord rather than a password, since the
 * association trains and welcomes its volunteers there. Only for a first invitation; the password
 * form stays below for those who prefer one.
 */
export function DiscordWelcome({token}: {token: string}) {
    const [invitation, setInvitation] = useState<{email: string} | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        if (!token) return;
        void invitationForTokenAction(token).then(res => {
            if (res.firstTime && res.discord && res.email) setInvitation({email: res.email});
        });
    }, [token]);

    if (!invitation) return null;

    const start = async () => {
        setBusy(true);
        try {
            // The invitation's link opens the first session...
            const password = throwawayPassword();
            const reset = await authClient.resetPassword({newPassword: password, token});
            if (reset.error) throw new Error(errorText(reset.error, "Ce lien d'invitation n'est plus valable"));
            const signedIn = await authClient.signIn.email({email: invitation.email, password});
            if (signedIn.error) throw new Error(errorText(signedIn.error, "Connexion impossible"));
            await beginDiscordWelcomeAction();
            // ...then Discord is linked; the password is removed when coming back
            const linked = await authClient.linkSocial({
                provider: "discord",
                callbackURL: "/auth/discord-welcome",
                // Cancelled or refused: the same page says so, instead of Better Auth's error page
                errorCallbackURL: "/auth/discord-welcome",
            });
            if (linked.error) throw new Error(errorText(linked.error, "Discord n'a pas pu être associé"));
        } catch (e) {
            toast.error((e as Error).message);
            setBusy(false);
        }
    };

    return (
        <div className="space-y-3 rounded-lg border bg-[#5865F2]/5 p-4">
            <p className="text-sm font-medium">Bienvenue ! Utilisez Discord pour vous connecter</p>
            <p className="text-sm text-muted-foreground">
                L&apos;association vous accompagne sur Discord : connectez-vous à Solar avec ce même compte, sans
                mot de passe à retenir. Votre nom complet et vos informations d&apos;adhésion restent dans Solar.
            </p>
            <Button type="button" className="w-full gap-2 bg-[#5865F2] text-white hover:bg-[#4752c4]" disabled={busy} onClick={() => void start()}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden/>}
                Continuer avec Discord
            </Button>
            <p className="text-center text-xs text-muted-foreground">ou choisissez un mot de passe ci-dessous</p>
        </div>
    );
}
