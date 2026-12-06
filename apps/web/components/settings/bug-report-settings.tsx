"use client";

import {useEffect, useId, useRef, useState} from "react";
import {CheckCircle2, ImagePlus, Loader2, X} from "lucide-react";
import {useTheme} from "next-themes";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {Label} from "@/components/ui/label";
import {Textarea} from "@/components/ui/textarea";
import {Checkbox} from "@/components/ui/checkbox";
import {sendBugReport} from "@/app/actions/bug-reports";
import {clientLogs, lastPageBefore, MAX_SENT_CHARS} from "@/lib/client-log";
import {DESCRIPTION_MAX, DESCRIPTION_MIN, MAX_SCREENSHOTS, SCREENSHOT_MAX_BYTES, SCREENSHOT_TYPES} from "@/lib/bug-reports";
import {desktopVersion} from "@/lib/desktop";

type Shot = {key: string; preview: string; name: string; id: string | null; error?: string};

/** Uploads one screenshot to the storage (only its uploader and the system administrators read it) */
async function upload(file: File): Promise<string> {
    const form = new FormData();
    form.append("file", file, file.name || "capture.png");
    const res = await fetch("/api/files", {method: "POST", body: form});
    if (!res.ok) throw new Error(res.status === 413 ? "trop lourde" : res.status === 415 ? "format refusé" : "envoi impossible");
    const {id} = await res.json() as {id: string};
    return id;
}

/**
 * Paramètres › Signaler un problème: a description, screenshots (chosen, dropped or pasted) and,
 * if the member agrees, the app's last log lines in this browser. Read in Administration ›
 * Système › Problèmes signalés.
 */
export function BugReportSettings() {
    const {resolvedTheme} = useTheme();
    const [description, setDescription] = useState("");
    const [shots, setShots] = useState<Shot[]>([]);
    const [withLogs, setWithLogs] = useState(true);
    const [showLogs, setShowLogs] = useState(false);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [sent, setSent] = useState(false);
    const fileInput = useRef<HTMLInputElement>(null);
    const ids = {description: useId(), logs: useId(), files: useId()};

    // Previews are freed when they go
    const previews = useRef(new Set<string>());
    useEffect(() => {
        const urls = previews.current;
        return () => urls.forEach(u => URL.revokeObjectURL(u));
    }, []);

    const addFiles = (files: File[]) => {
        setError(null);
        const room = MAX_SCREENSHOTS - shots.length;
        if (room <= 0) {
            setError(`${MAX_SCREENSHOTS} captures d'écran au plus.`);
            return;
        }
        for (const file of files.slice(0, room)) {
            const key = crypto.randomUUID();
            const preview = URL.createObjectURL(file);
            previews.current.add(preview);
            const name = file.name || "Capture collée";
            if (!SCREENSHOT_TYPES.has(file.type)) {
                setShots(s => [...s, {key, preview, name, id: null, error: "format refusé (PNG, JPEG ou WebP)"}]);
                continue;
            }
            if (file.size > SCREENSHOT_MAX_BYTES) {
                setShots(s => [...s, {key, preview, name, id: null, error: "trop lourde (10 Mo au plus)"}]);
                continue;
            }
            setShots(s => [...s, {key, preview, name, id: null}]);
            upload(file)
                .then(id => setShots(s => s.map(x => x.key === key ? {...x, id} : x)))
                .catch((e: Error) => setShots(s => s.map(x => x.key === key ? {...x, error: e.message} : x)));
        }
        if (files.length > room) setError(`${MAX_SCREENSHOTS} captures d'écran au plus : les suivantes n'ont pas été ajoutées.`);
    };

    const remove = (key: string) => setShots(s => s.filter(x => x.key !== key));

    // A screenshot pasted anywhere on the page (Ctrl+V, ⌘V) is added
    useEffect(() => {
        const onPaste = (event: ClipboardEvent) => {
            const files = Array.from(event.clipboardData?.files ?? []).filter(f => f.type.startsWith("image/"));
            if (files.length === 0) return;
            event.preventDefault();
            addFiles(files);
        };
        window.addEventListener("paste", onPaste);
        return () => window.removeEventListener("paste", onPaste);
    });

    const uploading = shots.some(s => !s.id && !s.error);
    const length = description.trim().length;

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        setError(null);
        if (length < DESCRIPTION_MIN) {
            setError(`Décrivez le problème en quelques mots (au moins ${DESCRIPTION_MIN} caractères).`);
            return;
        }
        setSending(true);
        const context: Record<string, string> = {
            webVersion: process.env.NEXT_PUBLIC_APP_VERSION || "?",
            userAgent: navigator.userAgent,
            platform: (navigator as Navigator & {userAgentData?: {platform?: string}}).userAgentData?.platform || navigator.platform || "?",
            screen: `${screen.width} × ${screen.height} (×${window.devicePixelRatio})`,
            viewport: `${window.innerWidth} × ${window.innerHeight}`,
            language: navigator.language,
            theme: resolvedTheme === "dark" ? "sombre" : resolvedTheme === "light" ? "clair" : resolvedTheme ?? "?",
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        };
        const desktop = await desktopVersion().catch(() => null);
        if (desktop) context.desktopVersion = desktop;
        const result = await sendBugReport({
            description,
            screenshots: shots.flatMap(s => s.id ? [s.id] : []),
            page: lastPageBefore("/app/settings"),
            context,
            logs: withLogs ? clientLogs(MAX_SENT_CHARS) : null,
        }).catch(() => ({error: "Envoi impossible : vérifiez votre connexion et réessayez."}));
        setSending(false);
        if ("error" in result) {
            setError(result.error);
            return;
        }
        setDescription("");
        setShots([]);
        setSent(true);
    };

    if (sent) {
        return (
            <Card>
                <CardContent className="flex flex-col items-start gap-3 pt-6">
                    <p className="flex items-center gap-2 font-medium">
                        <CheckCircle2 className="size-5 text-primary" aria-hidden/>
                        Merci, votre signalement est envoyé.
                    </p>
                    <p className="text-sm text-muted-foreground">
                        L&apos;équipe technique le lira. Si c&apos;est urgent (une écoute bloquée, par exemple), prévenez
                        aussi un·e référent·e en message privé.
                    </p>
                    <Button variant="outline" onClick={() => setSent(false)}>Signaler un autre problème</Button>
                </CardContent>
            </Card>
        );
    }

    const logCount = clientLogs(MAX_SENT_CHARS).length;

    return (
        <Card>
            <CardHeader>
                <CardTitle>Signaler un problème</CardTitle>
                <CardDescription>
                    Quelque chose ne marche pas, ou pas comme prévu ? Dites-le à l&apos;équipe technique. Ne mettez
                    rien d&apos;une écoute ici : ni nom, ni contenu d&apos;un échange.
                </CardDescription>
            </CardHeader>
            <CardContent>
                <form onSubmit={submit} className="space-y-6" noValidate>
                    <div className="space-y-2">
                        <Label htmlFor={ids.description}>Que s&apos;est-il passé ?</Label>
                        <Textarea id={ids.description} value={description} rows={6} maxLength={DESCRIPTION_MAX}
                                  onChange={e => setDescription(e.target.value)}
                                  placeholder="Ce que vous faisiez, ce qui s'est passé, ce que vous attendiez. Par exemple : « En cliquant sur M'inscrire dans le planning, rien ne se passe. »"
                                  aria-describedby={`${ids.description}-hint`}/>
                        <p id={`${ids.description}-hint`} className="text-xs text-muted-foreground">
                            {length < DESCRIPTION_MIN ? `Au moins ${DESCRIPTION_MIN} caractères.` : `${length} / ${DESCRIPTION_MAX}`}
                        </p>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor={ids.files}>Captures d&apos;écran (facultatif)</Label>
                        <p className="text-xs text-muted-foreground">
                            Jusqu&apos;à {MAX_SCREENSHOTS} images. Vous pouvez aussi en coller une ici (Ctrl+V, ou ⌘V sur Mac)
                            ou la glisser dans la zone.
                        </p>
                        <div className="flex flex-wrap gap-3"
                             onDragOver={e => e.preventDefault()}
                             onDrop={e => {
                                 e.preventDefault();
                                 addFiles(Array.from(e.dataTransfer.files));
                             }}>
                            {shots.map(s => (
                                <figure key={s.key} className="relative w-32">
                                    {/* eslint-disable-next-line @next/next/no-img-element -- a local preview (blob:) */}
                                    <img src={s.preview} alt={s.name} className={`h-24 w-32 rounded-md border object-cover ${s.error ? "opacity-40" : ""}`}/>
                                    {!s.id && !s.error && (
                                        <span className="absolute inset-0 flex items-center justify-center" role="status">
                                            <Loader2 className="size-5 animate-spin" aria-hidden/>
                                            <span className="sr-only">Envoi de {s.name}</span>
                                        </span>
                                    )}
                                    <Button type="button" variant="secondary" size="icon" onClick={() => remove(s.key)}
                                            className="absolute -right-2 -top-2 size-6 rounded-full shadow" aria-label={`Retirer ${s.name}`}>
                                        <X className="size-3.5"/>
                                    </Button>
                                    <figcaption className={`mt-1 truncate text-xs ${s.error ? "text-destructive" : "text-muted-foreground"}`}>
                                        {s.error ? `Non jointe : ${s.error}` : s.name}
                                    </figcaption>
                                </figure>
                            ))}
                            {shots.length < MAX_SCREENSHOTS && (
                                <button type="button" onClick={() => fileInput.current?.click()}
                                        className="flex h-24 w-32 flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                    <ImagePlus className="size-5" aria-hidden/>
                                    Ajouter une image
                                </button>
                            )}
                        </div>
                        <input ref={fileInput} id={ids.files} type="file" accept="image/png,image/jpeg,image/webp" multiple className="sr-only" tabIndex={-1}
                               onChange={e => {
                                   addFiles(Array.from(e.target.files ?? []));
                                   e.target.value = "";
                               }}/>
                    </div>

                    <div className="space-y-2">
                        <div className="flex items-start gap-3">
                            <Checkbox id={ids.logs} checked={withLogs} onCheckedChange={v => setWithLogs(v === true)} className="mt-0.5"/>
                            <div className="space-y-1">
                                <Label htmlFor={ids.logs}>Joindre les journaux techniques de l&apos;application</Label>
                                <p className="text-xs text-muted-foreground">
                                    Les messages techniques de Solar dans cet onglet ({logCount} ligne{logCount > 1 ? "s" : ""}, depuis son
                                    ouverture), les requêtes en échec et les pages visitées : ils aident beaucoup à comprendre le
                                    problème. Rien d&apos;une écoute n&apos;y figure.{" "}
                                    <button type="button" className="underline underline-offset-2" onClick={() => setShowLogs(v => !v)} aria-expanded={showLogs}>
                                        {showLogs ? "Masquer" : "Voir ce qui sera envoyé"}
                                    </button>
                                </p>
                            </div>
                        </div>
                        {showLogs && (
                            <pre className="max-h-64 overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-[11px] leading-4">
                                {logCount === 0 ? "Rien pour l'instant." : clientLogs(MAX_SENT_CHARS).map(l => `${l.at.slice(11, 19)} ${l.level.toUpperCase().padEnd(10)} ${l.message}`).join("\n")}
                            </pre>
                        )}
                    </div>

                    {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

                    <Button type="submit" disabled={sending || uploading}>
                        {(sending || uploading) && <Loader2 className="mr-2 size-4 animate-spin" aria-hidden/>}
                        {uploading ? "Envoi des images…" : "Envoyer le signalement"}
                    </Button>
                </form>
            </CardContent>
        </Card>
    );
}
