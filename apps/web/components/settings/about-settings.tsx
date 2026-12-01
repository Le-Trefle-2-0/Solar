"use client";

import {useEffect, useState, useSyncExternalStore} from "react";
import {format} from "date-fns";
import {fr} from "date-fns/locale";
import {Copy} from "lucide-react";
import {toast} from "sonner";
import {useTheme} from "next-themes";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {getApiBase} from "@/lib/api";
import {desktopVersion, isDesktop} from "@/lib/desktop";
import {describeDevice} from "@/lib/devices";

type Row = { label: string; value: string; mono?: boolean };

const BUILD_TIME = process.env.NEXT_PUBLIC_BUILD_TIME;

/** One block of label / value lines. */
function Rows({rows}: { rows: Row[] }) {
    return (
        <dl className="divide-y rounded-md border text-sm">
            {rows.map(r => (
                <div key={r.label} className="flex flex-col gap-0.5 px-3 py-2 sm:flex-row sm:gap-4">
                    <dt className="shrink-0 text-muted-foreground sm:w-48">{r.label}</dt>
                    <dd className={r.mono ? "break-all font-mono text-xs leading-5" : "break-words"}>{r.value}</dd>
                </div>
            ))}
        </dl>
    );
}

/**
 * Versions and technical details of this client, for testing and bug reports: the site's version
 * and build, the desktop app's version when running in it, the servers and the API's answer.
 */
/** The theme and the browser's details only exist in the browser: nothing is drawn by the server. */
const useMounted = () => useSyncExternalStore(() => () => undefined, () => true, () => false);

export function AboutSettings({userId}: { userId: string }) {
    return useMounted() ? <InnerAboutSettings userId={userId}/> : null;
}

function InnerAboutSettings({userId}: { userId: string }) {
    const {resolvedTheme, theme} = useTheme();
    const [desktop, setDesktop] = useState<string | null>(null);
    const [api, setApi] = useState<string>("…");
    const [client, setClient] = useState<{ device: string; agent: string; screen: string; language: string } | null>(null);

    useEffect(() => {
        let cancelled = false;
        const started = performance.now();
        fetch(`${getApiBase()}/health`, {cache: "no-store"})
            .then(res => res.ok ? res.json() : Promise.reject(new Error(String(res.status))))
            .then(body => !cancelled && setApi(`${body?.status ?? "?"} · ${Math.round(performance.now() - started)} ms`))
            .catch(e => !cancelled && setApi(`injoignable (${e instanceof Error ? e.message : "erreur"})`));
        if (isDesktop()) void desktopVersion().then(v => !cancelled && setDesktop(v ?? "inconnue"));
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the browser's details, read once mounted
        setClient({
            device: describeDevice(navigator.userAgent).label,
            agent: navigator.userAgent,
            screen: `${window.screen.width}×${window.screen.height} · ${window.devicePixelRatio}x · fenêtre ${window.innerWidth}×${window.innerHeight}`,
            language: navigator.language,
        });
        return () => {
            cancelled = true;
        };
    }, []);

    const site: Row[] = [
        {label: "Version", value: process.env.NEXT_PUBLIC_APP_VERSION || "?"},
        {label: "Commit", value: process.env.NEXT_PUBLIC_COMMIT || "inconnu", mono: true},
        {label: "Compilé le", value: BUILD_TIME ? format(new Date(BUILD_TIME), "d MMMM yyyy 'à' HH:mm", {locale: fr}) : "?"},
        {label: "Environnement", value: process.env.NODE_ENV === "production" ? "production" : "développement"},
    ];
    const clientRows: Row[] = [
        {label: "Client", value: client?.device ?? "…"},
        ...(desktop ? [{label: "Application de bureau", value: `version ${desktop}`}] : []),
        {label: "Thème", value: theme === "system" ? `automatique (${resolvedTheme === "dark" ? "sombre" : "clair"})` : theme === "dark" ? "sombre" : "clair"},
        {label: "Écran", value: client?.screen ?? "…"},
        {label: "Langue", value: client?.language ?? "…"},
        {label: "Navigateur", value: client?.agent ?? "…", mono: true},
    ];
    const servers: Row[] = [
        {label: "API", value: getApiBase(), mono: true},
        {label: "État de l'API", value: api},
        {label: "Temps réel", value: process.env.NEXT_PUBLIC_WS_URL || "?", mono: true},
        {label: "Vocal", value: process.env.NEXT_PUBLIC_VOICE_URL || "?", mono: true},
        {label: "Compte", value: userId, mono: true},
    ];

    const copy = async () => {
        const text = [["Site", site], ["Client", clientRows], ["Serveurs", servers]]
            .map(([title, rows]) => `${title}\n${(rows as Row[]).map(r => `  ${r.label} : ${r.value}`).join("\n")}`)
            .join("\n\n");
        try {
            await navigator.clipboard.writeText(text);
            toast.success("Informations copiées");
        } catch {
            toast.error("La copie n'a pas fonctionné");
        }
    };

    return (
        <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4">
                <div className="space-y-1.5">
                    <CardTitle>Informations techniques</CardTitle>
                    <CardDescription>À joindre à un signalement de bug : elles disent quelle version vous utilisez.</CardDescription>
                </div>
                <Button size="sm" variant="outline" onClick={copy}><Copy aria-hidden/> Copier</Button>
            </CardHeader>
            <CardContent className="space-y-5">
                <section className="space-y-2">
                    <h3 className="text-sm font-semibold">Site Solar</h3>
                    <Rows rows={site}/>
                </section>
                <section className="space-y-2">
                    <h3 className="text-sm font-semibold">Cet appareil</h3>
                    <Rows rows={clientRows}/>
                </section>
                <section className="space-y-2">
                    <h3 className="text-sm font-semibold">Serveurs</h3>
                    <Rows rows={servers}/>
                </section>
            </CardContent>
        </Card>
    );
}
