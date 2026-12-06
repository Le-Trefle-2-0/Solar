"use client";

import {useMemo, useState, useTransition} from "react";
import {useRouter} from "next/navigation";
import {CheckCircle2, Download, Loader2, RotateCcw} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {setBugReportResolved} from "@/app/actions/bug-reports";
import type {ClientLogEntry, ClientLogLevel} from "@/lib/client-log";
import {cn} from "@/lib/utils";

/** "À traiter" or "Traité", and the button that switches it */
export function BugReportStatus({id, resolved, resolvedLabel}: {id: string; resolved: boolean; resolvedLabel: string | null}) {
    const router = useRouter();
    const [pending, start] = useTransition();
    const toggle = () => start(async () => {
        const result = await setBugReportResolved(id, !resolved);
        if ("error" in result) toast.error(result.error);
        else router.refresh();
    });
    return (
        <div className="flex flex-wrap items-center gap-3 rounded-md border p-3">
            <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium",
                resolved ? "bg-muted text-muted-foreground" : "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100")}>
                {resolved ? "Traité" : "À traiter"}
            </span>
            {resolvedLabel && <span className="text-sm text-muted-foreground">{resolvedLabel}</span>}
            <Button size="sm" variant={resolved ? "outline" : "default"} className="ml-auto" onClick={toggle} disabled={pending}>
                {pending ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden/> : resolved ? <RotateCcw className="mr-2 size-4" aria-hidden/> : <CheckCircle2 className="mr-2 size-4" aria-hidden/>}
                {resolved ? "Rouvrir" : "Marquer comme traité"}
            </Button>
        </div>
    );
}

const LEVELS: {id: ClientLogLevel; label: string}[] = [
    {id: "error", label: "Erreurs"},
    {id: "network", label: "Réseau"},
    {id: "warn", label: "Avertissements"},
    {id: "info", label: "Infos"},
    {id: "log", label: "Messages"},
    {id: "debug", label: "Débogage"},
    {id: "navigation", label: "Pages"},
];

const LEVEL_STYLE: Record<ClientLogLevel, string> = {
    error: "text-red-700 dark:text-red-400",
    network: "text-fuchsia-700 dark:text-fuchsia-400",
    debug: "text-muted-foreground",
    warn: "text-amber-700 dark:text-amber-400",
    info: "text-sky-700 dark:text-sky-400",
    log: "",
    navigation: "text-primary",
};

/** The member's log lines: filtered by level and text, downloadable */
export function BugReportLogs({id, logs}: {id: string; logs: ClientLogEntry[]}) {
    const [hidden, setHidden] = useState<Set<ClientLogLevel>>(new Set());
    const [query, setQuery] = useState("");
    const shown = useMemo(() => {
        const q = query.trim().toLowerCase();
        return logs.filter(l => !hidden.has(l.level) && (!q || l.message.toLowerCase().includes(q)));
    }, [logs, hidden, query]);
    const count = (level: ClientLogLevel) => logs.filter(l => l.level === level).length;

    const download = () => {
        const blob = new Blob([JSON.stringify(logs, null, 2)], {type: "application/json"});
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `signalement-${id}-journaux.json`;
        a.click();
        URL.revokeObjectURL(url);
    };

    if (logs.length === 0) return <p className="text-sm text-muted-foreground">Joints, mais vides.</p>;

    return (
        <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
                {LEVELS.map(l => {
                    const on = !hidden.has(l.id);
                    return (
                        <button key={l.id} type="button" aria-pressed={on}
                                onClick={() => setHidden(h => {
                                    const next = new Set(h);
                                    if (on) next.add(l.id); else next.delete(l.id);
                                    return next;
                                })}
                                className={cn("rounded-full border px-2.5 py-0.5 text-xs transition-colors",
                                    on ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted")}>
                            {l.label} ({count(l.id)})
                        </button>
                    );
                })}
                <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Rechercher" aria-label="Rechercher dans les journaux" className="h-8 w-48"/>
                <Button size="sm" variant="outline" className="ml-auto" onClick={download}>
                    <Download className="mr-2 size-4" aria-hidden/>Télécharger
                </Button>
            </div>
            <ol className="max-h-[32rem] overflow-auto rounded-md border bg-muted/30 p-3 font-mono text-[11px] leading-4" aria-label="Lignes de journal">
                {shown.map((l, i) => (
                    <li key={i} className={cn("flex gap-2 whitespace-pre-wrap break-all py-0.5", LEVEL_STYLE[l.level])}>
                        <span className="shrink-0 text-muted-foreground">{l.at.slice(11, 19)}</span>
                        <span className="w-20 shrink-0 uppercase">{l.level === "navigation" ? "page" : l.level}</span>
                        <span className="min-w-0">{l.message}</span>
                    </li>
                ))}
                {shown.length === 0 && <li className="text-muted-foreground">Aucune ligne pour ces filtres.</li>}
            </ol>
            <p className="text-xs text-muted-foreground">Heures en UTC. {shown.length} ligne{shown.length > 1 ? "s" : ""} sur {logs.length}.</p>
        </div>
    );
}
