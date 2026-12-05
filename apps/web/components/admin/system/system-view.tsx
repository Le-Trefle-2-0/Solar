"use client";

import {useCallback, useEffect, useRef, useState} from "react";
import {toast} from "sonner";
import {CheckCircle2, Download, Loader2, Mail, RefreshCw, ShieldCheck, XCircle} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Switch} from "@/components/ui/switch";
import {Badge} from "@/components/ui/badge";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {cn} from "@/lib/utils";
import type {LogLine} from "@/lib/logLine";
import type {SystemStatus} from "@/lib/systemServer";
import {myAccess, sendTestEmail} from "@/app/actions/system";

type Service = {id: string; label: string};

const LEVEL_STYLE: Record<string, string> = {
    trace: "text-muted-foreground",
    debug: "text-muted-foreground",
    info: "text-sky-700 dark:text-sky-400",
    warn: "text-amber-700 dark:text-amber-400",
    error: "text-red-700 dark:text-red-400",
    fatal: "text-red-700 dark:text-red-400 font-bold",
};

const duration = (s: number) => {
    const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    return d ? `${d} j ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
};

const clock = (t?: number) => t === undefined ? "" : new Date(t).toLocaleString("fr-FR", {
    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

function StatusCard() {
    const [status, setStatus] = useState<SystemStatus | null>(null);
    const [loading, setLoading] = useState(false);
    const load = useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetch("/api/admin/system/status", {cache: "no-store"});
            if (!res.ok) throw new Error(String(res.status));
            setStatus(await res.json());
        } catch {
            toast.error("L'état des services n'a pas pu être lu");
        }
        setLoading(false);
    }, []);
    useEffect(() => {
        const timer = setTimeout(() => void load(), 0);
        return () => clearTimeout(timer);
    }, [load]);

    return (
        <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4">
                <div className="grid gap-1.5">
                    <CardTitle>État des services</CardTitle>
                    <CardDescription>
                        Chaque service interrogé depuis le serveur du site{status ? `, à ${new Date(status.checkedAt).toLocaleTimeString("fr-FR")}` : ""}.
                    </CardDescription>
                </div>
                <Button variant="outline" size="sm" onClick={load} disabled={loading}>
                    {loading ? <Loader2 className="mr-2 size-4 animate-spin"/> : <RefreshCw className="mr-2 size-4"/>} Vérifier
                </Button>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
                {!status ? <p className="text-sm text-muted-foreground">Vérification…</p> : (
                    <>
                        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {status.checks.map(c => (
                                <li key={c.id} className="flex items-start gap-2 rounded-lg border p-3">
                                    {c.ok
                                        ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden/>
                                        : <XCircle className="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden/>}
                                    <div className="min-w-0">
                                        <p className="text-sm font-medium">{c.label}</p>
                                        <p className={cn("text-xs break-words", c.ok ? "text-muted-foreground" : "text-red-700 dark:text-red-400")}>
                                            {c.ok ? `Répond en ${c.ms} ms` : `Ne répond pas${c.detail ? ` : ${c.detail}` : ""}`}
                                        </p>
                                    </div>
                                </li>
                            ))}
                        </ul>
                        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                            {[
                                ["Version", `${status.version}${status.commit ? ` (${status.commit})` : ""}`],
                                ["Construite le", status.buildTime ? new Date(status.buildTime).toLocaleString("fr-FR") : "?"],
                                ["Environnement", status.environment],
                                ["Node.js", status.node],
                                ["Serveur", status.host],
                                ["Site lancé depuis", duration(status.uptimeSeconds)],
                                ["Mémoire du site", `${status.memoryMb} Mo`],
                                ["Mémoire libre du serveur", `${status.systemMemory.freeMb} / ${status.systemMemory.totalMb} Mo`],
                                ["Charge (1, 5, 15 min)", status.systemLoad.join(" · ")],
                            ].map(([k, v]) => (
                                <div key={k} className="flex justify-between gap-4 border-b py-1.5">
                                    <dt className="text-muted-foreground">{k}</dt>
                                    <dd className="text-right font-mono text-xs leading-5">{v}</dd>
                                </div>
                            ))}
                        </dl>
                        <div className="flex flex-wrap gap-2">
                            {status.configuration.map(c => (
                                <Badge key={c.label} variant={c.on ? "secondary" : "outline"} className={cn(!c.on && "text-muted-foreground")}>
                                    {c.label} : {c.on ? "configuré" : "non configuré"}
                                </Badge>
                            ))}
                        </div>
                    </>
                )}
            </CardContent>
        </Card>
    );
}

function LogsCard({services}: {services: Service[]}) {
    const [service, setService] = useState(services[0]?.id ?? "api");
    const [level, setLevel] = useState("all");
    const [query, setQuery] = useState("");
    const [limit, setLimit] = useState("300");
    const [live, setLive] = useState(false);
    const [data, setData] = useState<{lines: LogLine[]; total: number; files: string[]} | null>(null);
    const [loading, setLoading] = useState(false);
    const bottom = useRef<HTMLDivElement>(null);

    const params = useCallback((extra: Record<string, string> = {}) => {
        const p = new URLSearchParams({service, limit, ...extra});
        if (level !== "all") p.set("level", level);
        if (query.trim()) p.set("q", query.trim());
        return p.toString();
    }, [service, level, query, limit]);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetch(`/api/admin/system/logs?${params()}`, {cache: "no-store"});
            if (!res.ok) throw new Error(String(res.status));
            setData(await res.json());
        } catch {
            toast.error("Les journaux n'ont pas pu être lus");
        }
        setLoading(false);
    }, [params]);

    // Filters applied as they change; the search a moment after typing stops
    useEffect(() => {
        const timer = setTimeout(() => void load(), 300);
        return () => clearTimeout(timer);
    }, [load]);
    useEffect(() => {
        if (!live) return;
        const timer = setInterval(() => void load(), 5000);
        return () => clearInterval(timer);
    }, [live, load]);
    // The latest lines in view, as in a terminal: the box scrolls, never the page
    useEffect(() => {
        const box = bottom.current?.parentElement;
        if (box) box.scrollTop = box.scrollHeight;
    }, [data]);

    return (
        <Card>
            <CardHeader>
                <CardTitle>Journaux</CardTitle>
                <CardDescription>
                    Les dernières lignes de chaque service, les plus récentes en bas.
                    {data?.files.length ? ` Lu dans ${data.files.join(", ")}.` : ""}
                </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
                <div className="flex flex-wrap items-end gap-3">
                    <div className="grid gap-1.5">
                        <Label htmlFor="log-service">Service</Label>
                        <Select value={service} onValueChange={setService}>
                            <SelectTrigger id="log-service" className="w-40"><SelectValue/></SelectTrigger>
                            <SelectContent>
                                {services.map(s => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="grid gap-1.5">
                        <Label htmlFor="log-level">Niveau</Label>
                        <Select value={level} onValueChange={setLevel}>
                            <SelectTrigger id="log-level" className="w-44"><SelectValue/></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">Tout</SelectItem>
                                <SelectItem value="info">Infos et plus</SelectItem>
                                <SelectItem value="warn">Avertissements et erreurs</SelectItem>
                                <SelectItem value="error">Erreurs seulement</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="grid min-w-48 flex-1 gap-1.5">
                        <Label htmlFor="log-query">Rechercher</Label>
                        <Input id="log-query" value={query} onChange={e => setQuery(e.target.value)} placeholder="/v1/tickets, reqId, message…"/>
                    </div>
                    <div className="grid gap-1.5">
                        <Label htmlFor="log-limit">Lignes</Label>
                        <Select value={limit} onValueChange={setLimit}>
                            <SelectTrigger id="log-limit" className="w-24"><SelectValue/></SelectTrigger>
                            <SelectContent>
                                {["100", "300", "1000", "2000"].map(n => <SelectItem key={n} value={n}>{n}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <Button variant="outline" size="sm" onClick={load} disabled={loading}>
                        {loading ? <Loader2 className="mr-2 size-4 animate-spin"/> : <RefreshCw className="mr-2 size-4"/>} Actualiser
                    </Button>
                    <div className="flex items-center gap-2">
                        <Switch id="log-live" checked={live} onCheckedChange={setLive}/>
                        <Label htmlFor="log-live" className="font-normal">Suivre en direct (toutes les 5 s)</Label>
                    </div>
                    <Button variant="ghost" size="sm" asChild className="ml-auto">
                        <a href={`/api/admin/system/logs?${params({download: "1"})}`} download>
                            <Download className="mr-2 size-4"/> Télécharger
                        </a>
                    </Button>
                </div>
                {data && (
                    <p className="text-xs text-muted-foreground" aria-live="polite">
                        {data.total === 0 ? "Aucune ligne." : `${data.lines.length} dernière${data.lines.length > 1 ? "s" : ""} ligne${data.lines.length > 1 ? "s" : ""} sur ${data.total}.`}
                    </p>
                )}
                <div className="max-h-[60vh] overflow-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-5" role="log" aria-label="Lignes du journal">
                    {data?.lines.map((l, i) => (
                        <div key={i} className={cn("whitespace-pre-wrap break-words", l.stderr && !l.level && "text-red-700 dark:text-red-400")}>
                            <span className="text-muted-foreground">{clock(l.time)}</span>
                            {l.level && <span className={cn("ml-2 uppercase", LEVEL_STYLE[l.level])}>{l.level.padEnd(5)}</span>}
                            <span className="ml-2">{l.text}</span>
                            {l.details && <span className="ml-2 text-muted-foreground">{l.details}</span>}
                            {l.stack && <div className="pl-4 text-muted-foreground">{l.stack}</div>}
                        </div>
                    ))}
                    {data && data.files.length === 0 && (
                        <p className="font-sans text-muted-foreground">Aucun fichier de journal trouvé pour ce service sur ce serveur.</p>
                    )}
                    <div ref={bottom}/>
                </div>
            </CardContent>
        </Card>
    );
}

function ToolsCard() {
    const [sending, setSending] = useState(false);
    const [access, setAccess] = useState<Awaited<ReturnType<typeof myAccess>> | null>(null);

    const testEmail = async () => {
        setSending(true);
        const result = await sendTestEmail().catch(() => ({error: "Une erreur est survenue"}));
        if ("error" in result) toast.error(result.error);
        else toast.success(`E-mail de test envoyé à ${result.to}`);
        setSending(false);
    };
    const showAccess = async () => {
        try {
            setAccess(await myAccess());
        } catch {
            toast.error("Vos accès n'ont pas pu être lus");
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle>Outils</CardTitle>
                <CardDescription>Pour vérifier qu&apos;un envoi fonctionne ou comprendre ce qu&apos;un compte peut faire.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
                    <div className="grid gap-1">
                        <p className="text-sm font-medium">E-mail de test</p>
                        <p className="text-sm text-muted-foreground">Envoie un e-mail à votre propre adresse, depuis ce serveur.</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={testEmail} disabled={sending}>
                        {sending ? <Loader2 className="mr-2 size-4 animate-spin"/> : <Mail className="mr-2 size-4"/>} Envoyer
                    </Button>
                </div>
                <div className="flex flex-col gap-3 rounded-lg border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="grid gap-1">
                            <p className="text-sm font-medium">Mes accès</p>
                            <p className="text-sm text-muted-foreground">Vos rôles et les permissions qui s&apos;appliquent vraiment à votre session.</p>
                        </div>
                        <Button variant="outline" size="sm" onClick={showAccess}>
                            <ShieldCheck className="mr-2 size-4"/> Afficher
                        </Button>
                    </div>
                    {access && (
                        <div className="flex flex-col gap-2 text-sm">
                            <p>
                                Rôles : {access.roles.length ? access.roles.join(", ") : "aucun"}
                                {access.isOwner && " · propriétaire (toutes les permissions)"}
                                {access.needsTwoFactor && " · permissions sensibles suspendues tant que la double authentification n'est pas activée"}
                            </p>
                            <ul className="flex flex-wrap gap-1.5">
                                {access.permissions.map(p => <li key={p.id}><Badge variant="secondary" title={p.id}>{p.label}</Badge></li>)}
                            </ul>
                        </div>
                    )}
                </div>
            </CardContent>
        </Card>
    );
}

/** Administration › Système: the services' state, their logs, and a few diagnostics. */
export function SystemView({services}: {services: Service[]}) {
    return (
        <div className="flex flex-col gap-6 pt-4">
            <StatusCard/>
            <LogsCard services={services}/>
            <ToolsCard/>
        </div>
    );
}
