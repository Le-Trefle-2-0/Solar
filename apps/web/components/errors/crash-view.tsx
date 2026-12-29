"use client";

import Link from "next/link";
import {useEffect, useState, useSyncExternalStore, useTransition} from "react";
import {Loader2, RotateCw} from "lucide-react";
import {Button} from "@/components/ui/button";
import {ErrorView, NeedToTalk} from "@/components/errors/error-view";
import {ERROR_TEXT, errorKind, errorReference} from "@/lib/error-kind";

const watchOnline = (update: () => void) => {
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
        window.removeEventListener("online", update);
        window.removeEventListener("offline", update);
    };
};

/** A retry that fails draws this screen anew, without its state: when the last one was, to say that it did not help */
let lastRetry = 0;
const RETRY_FRESH_MS = 15_000;

/**
 * A page that broke (error.tsx): why, a button that tries again without losing the rest, and the way out.
 * In Solar, the way to report it too.
 */
export function CrashView({error, retry, inApp, className}: {
    error: unknown;
    retry: () => void;
    inApp: boolean;
    className?: string;
}) {
    const online = useSyncExternalStore(watchOnline, () => navigator.onLine !== false, () => true);
    // Decided when the page broke; only the connection may change it since
    const kind = errorKind(error, online);
    const reference = errorReference(error);
    const text = ERROR_TEXT[kind];
    const [retrying, startRetry] = useTransition();
    const [tried] = useState(() => Date.now() - lastRetry < RETRY_FRESH_MS);

    // For the bug report's journal (lib/client-log.ts)
    useEffect(() => console.error("[page error]", error), [error]);

    const again = () => {
        // The files of the new version only come with a full reload
        if (kind === "update") return window.location.reload();
        lastRetry = Date.now();
        startRetry(() => retry());
    };

    return (
        <ErrorView
            pose="broken"
            title={text.title}
            className={className}
            actions={<>
                <Button onClick={again} disabled={retrying}>
                    {retrying ? <Loader2 className="animate-spin" aria-hidden/> : <RotateCw aria-hidden/>}
                    {retrying ? "Nouvel essai…" : text.action}
                </Button>
                <Button variant="outline" asChild>
                    <Link href={inApp ? "/app" : "/"}>Retour à l&apos;accueil</Link>
                </Button>
            </>}
            footer={inApp ? (
                kind === "failure" && <p>
                    Le problème continue ?{" "}
                    <Link href="/app/settings?section=bug" className="font-medium text-foreground underline underline-offset-2">Signalez-le</Link>
                    {reference ? <> en donnant cette référence : <code className="select-all rounded bg-foreground/10 px-1.5 py-0.5 text-foreground">{reference}</code>.</> : "."}
                </p>
            ) : <NeedToTalk/>}
        >
            <p role="alert">{text.text}</p>
            {tried && !retrying && kind === "failure" && (
                <p role="status">Le nouvel essai n&apos;a pas suffi. Patientez une minute avant de réessayer.</p>
            )}
        </ErrorView>
    );
}
