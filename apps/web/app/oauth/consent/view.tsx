"use client";

import {useState} from "react";
import Image from "next/image";
import {createAuthClient} from "better-auth/react";
import {oauthProviderClient} from "@better-auth/oauth-provider/client";
import {Bot, Check, ShieldAlert} from "lucide-react";
import {Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {getWebBase} from "@/lib/api";
import {errorText} from "@/lib/error-text";

// This page's own client: its plugin adds the page's signed OAuth query to each request, which
// the site's other forms must never send
const oauthClient = createAuthClient({baseURL: getWebBase(), plugins: [oauthProviderClient()]});

function Frame({children}: {children: React.ReactNode}) {
    return (
        <main className="flex grow flex-col items-center justify-center p-4 w-full">
            <div className="w-full max-w-[440px]">
                <Image src="/solar/solar-logo-signature-couleur.svg" alt="Solar, un outil du Trèfle 2.0"
                       width={915} height={462} priority className="mx-auto mb-6 h-auto w-48"/>
                {children}
            </div>
        </main>
    );
}

export function ConsentMessage({title, text}: {title: string; text: string}) {
    return (
        <Frame>
            <Card>
                <CardHeader>
                    <CardTitle>{title}</CardTitle>
                    <CardDescription>{text}</CardDescription>
                </CardHeader>
            </Card>
        </Frame>
    );
}

export function ConsentView({clientName, clientSite, account, scopes}: {
    clientName: string;
    clientSite: string | null;
    account: string;
    scopes: {id: string; label: string}[];
}) {
    const [busy, setBusy] = useState<"accept" | "deny" | null>(null);
    const [error, setError] = useState<string | null>(null);

    const answer = async (accept: boolean) => {
        setBusy(accept ? "accept" : "deny");
        setError(null);
        // On success the client follows the redirect back to the application
        const {error} = await oauthClient.oauth2.consent({accept});
        if (error) {
            setError(errorText(error, "La demande n’a pas pu aboutir. Relancez la connexion depuis votre application."));
            setBusy(null);
        }
    };

    return (
        <Frame>
            <Card>
                <CardHeader>
                    <div className="mb-2 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <Bot className="size-5"/>
                    </div>
                    <CardTitle>Autoriser « {clientName} » ?</CardTitle>
                    <CardDescription>
                        {clientSite ? <>Cette application ({clientSite}) </> : <>Cette application </>}
                        demande à accéder à Solar avec votre compte <span className="font-medium text-foreground">{account}</span>.
                        Elle aura les mêmes droits que vous, jamais plus.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                    <ul className="space-y-2 text-sm">
                        {scopes.map(s => (
                            <li key={s.id} className="flex gap-2">
                                <Check className="mt-0.5 size-4 shrink-0 text-primary"/>
                                <span>{s.label}</span>
                            </li>
                        ))}
                    </ul>
                    <p className="flex gap-2 rounded-md bg-muted p-3 text-xs text-muted-foreground">
                        <ShieldAlert className="size-4 shrink-0"/>
                        <span>
                            Ce que l’application lit est envoyé à son fournisseur d’IA. Le contenu des écoutes n’est jamais
                            transmis. Vous pourrez retirer cet accès à tout moment dans vos paramètres.
                        </span>
                    </p>
                    {error && <p className="text-sm text-destructive">{error}</p>}
                </CardContent>
                <CardFooter className="flex gap-2">
                    <Button variant="outline" className="flex-1" disabled={!!busy} onClick={() => answer(false)}>
                        {busy === "deny" ? "…" : "Refuser"}
                    </Button>
                    <Button className="flex-1" disabled={!!busy} onClick={() => answer(true)}>
                        {busy === "accept" ? "…" : "Autoriser"}
                    </Button>
                </CardFooter>
            </Card>
        </Frame>
    );
}
