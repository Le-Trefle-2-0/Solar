"use client";

import {useCallback, useEffect, useState} from "react";
import {Bot, Copy, Unplug} from "lucide-react";
import {toast} from "sonner";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {listConnectedApps, revokeConnectedApp, type ConnectedApp} from "@/app/actions/ai-apps";

/**
 * Settings › Sécurité: Solar's MCP server address, to add to an AI assistant (Claude, ChatGPT…),
 * and the assistants allowed so far, whose access can be taken back.
 */
export function AiAppsSettings() {
    const [apps, setApps] = useState<ConnectedApp[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const [confirm, confirmDialog] = useConfirm();
    const [address, setAddress] = useState("");

    const load = useCallback(async () => {
        const res = await listConnectedApps();
        if ("error" in res) setFailed(true);
        else setApps(res);
    }, []);

    useEffect(() => {
        setAddress(`${window.location.origin}/api/mcp`);
        void load();
    }, [load]);

    const revoke = async (app: ConnectedApp) => {
        const ok = await confirm({
            title: `Retirer l’accès de « ${app.name} » ?`,
            description: "L’application ne pourra plus rien lire ni faire dans Solar. Pour l’utiliser de nouveau, il faudra l’autoriser une nouvelle fois.",
            action: "Retirer l’accès",
            destructive: true,
        });
        if (!ok) return;
        setBusy(app.id);
        const res = await revokeConnectedApp(app.id);
        setBusy(null);
        if ("error" in res) return toast.error(res.error);
        toast.success(`Accès de « ${app.name} » retiré.`);
        setApps(list => list?.filter(a => a.id !== app.id) ?? null);
    };

    return (
        <Card>
            {confirmDialog}
            <CardHeader>
                <CardTitle>Assistants IA</CardTitle>
                <CardDescription>
                    Connectez un assistant (Claude, ChatGPT…) à Solar : il pourra consulter votre planning, les chats
                    bénévoles et ce que votre rôle vous permet de voir, et, si vous l’y autorisez, vous inscrire à une
                    permanence ou écrire en votre nom. Jamais le contenu des écoutes.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="space-y-1.5">
                    <p className="text-sm font-medium">Adresse du serveur MCP</p>
                    <div className="flex gap-2">
                        <code className="flex-1 truncate rounded-md border bg-muted/40 px-3 py-2 text-xs leading-5">{address}</code>
                        <Button variant="outline" size="icon" aria-label="Copier l’adresse" title="Copier l’adresse" onClick={async () => {
                            await navigator.clipboard.writeText(address);
                            toast.success("Adresse copiée.");
                        }}>
                            <Copy className="h-4 w-4"/>
                        </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Ajoutez-la comme connecteur ou serveur MCP dans votre assistant : il vous enverra ici pour vous
                        connecter et lui donner accès.
                    </p>
                </div>

                {failed ? (
                    <p className="text-sm text-muted-foreground text-center py-4">La liste des assistants n’a pas pu être chargée.</p>
                ) : apps === null ? null : apps.length ? (
                    <div className="space-y-3">
                        {apps.map(app => (
                            <div key={app.id} className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 p-4">
                                <div className="flex min-w-0 items-center gap-3">
                                    <Bot className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden/>
                                    <div className="min-w-0">
                                        <p className="truncate text-sm font-medium">{app.name}{app.site ? <span className="text-muted-foreground font-normal"> · {app.site}</span> : null}</p>
                                        <p className="text-xs text-muted-foreground">
                                            Autorisé le {new Date(app.since).toLocaleDateString("fr-FR", {day: "numeric", month: "long", year: "numeric"})}
                                            {" "}• {app.scopes.includes("solar:write") ? "lecture et actions" : "lecture seule"}
                                        </p>
                                    </div>
                                </div>
                                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-destructive"
                                        aria-label={`Retirer l’accès de ${app.name}`} title="Retirer l’accès"
                                        disabled={busy === app.id} onClick={() => revoke(app)}>
                                    <Unplug className="h-4 w-4"/>
                                </Button>
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className="text-sm text-muted-foreground text-center py-2">Aucun assistant connecté.</p>
                )}
            </CardContent>
        </Card>
    );
}
