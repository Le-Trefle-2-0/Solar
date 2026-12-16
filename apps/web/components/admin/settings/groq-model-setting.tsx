"use client";

import {useCallback, useEffect, useState} from "react";
import {toast} from "sonner";
import {Loader2, RefreshCw} from "lucide-react";
import {Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui";
import {loadGroqModels, setGroqModel} from "@/app/actions/recruitmentSettings";
import type {GroqModel} from "@/lib/groq";

const tokens = (n: number) => n >= 1000 ? `${Math.round(n / 1024)} k` : String(n);

/**
 * The Groq model that writes the short summary of each offer: the list comes from Groq at each
 * visit (and on « Actualiser »), so a new model shows up here as soon as Groq offers it.
 */
export function GroqModelSetting() {
    const [models, setModels] = useState<GroqModel[] | null>(null);
    const [current, setCurrent] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState<"load" | "save" | null>("load");

    const load = useCallback(async (fresh: boolean) => {
        setBusy("load");
        const result = await loadGroqModels(fresh);
        setBusy(null);
        if ("error" in result) {
            setError(result.error);
            return;
        }
        setError(null);
        setModels(result.models);
        setCurrent(result.current);
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the list is asked of Groq once the card shows
        void load(false);
    }, [load]);

    const choose = async (model: string) => {
        const before = current;
        setCurrent(model);
        setBusy("save");
        const result = await setGroqModel(model);
        setBusy(null);
        if ("error" in result) {
            setCurrent(before);
            toast.error(result.error);
        } else toast.success(`Les prochains résumés utiliseront ${model}`);
    };

    // The chosen model may have been retired by Groq: it stays visible, marked
    const missing = !!current && !!models && !models.some(m => m.id === current);

    return (
        <Card>
            <CardHeader>
                <CardTitle>Résumé des offres</CardTitle>
                <CardDescription>
                    À l&apos;enregistrement d&apos;un recrutement, un modèle d&apos;IA hébergé par Groq écrit le court résumé de l&apos;offre,
                    à partir de son titre et de sa description (rien sur les candidat·es). La liste vient de Groq : un nouveau modèle y
                    apparaît dès qu&apos;il est proposé.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                    <Label htmlFor="groq-model" className="shrink-0">Modèle</Label>
                    <Select value={current ?? undefined} onValueChange={v => void choose(v)} disabled={!models || busy !== null}>
                        <SelectTrigger id="groq-model" className="w-full sm:w-80">
                            <SelectValue placeholder={busy === "load" ? "Chargement…" : "Choisir un modèle"}/>
                        </SelectTrigger>
                        <SelectContent>
                            {missing && <SelectItem value={current!}>{current} (n&apos;est plus proposé)</SelectItem>}
                            {models?.map(m => (
                                <SelectItem key={m.id} value={m.id}>
                                    {m.id}
                                    <span className="ml-2 text-xs text-muted-foreground">{[m.ownedBy, m.contextWindow ? `${tokens(m.contextWindow)} tokens` : ""].filter(Boolean).join(" · ")}</span>
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Button variant="outline" size="sm" onClick={() => void load(true)} disabled={busy !== null}>
                        {busy === "load" ? <Loader2 className="animate-spin" aria-hidden/> : <RefreshCw aria-hidden/>} Actualiser
                    </Button>
                </div>
                {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
                {missing && (
                    <p className="text-sm text-amber-700 dark:text-amber-400">
                        Groq ne propose plus ce modèle : les résumés échouent tant qu&apos;un autre n&apos;est pas choisi.
                    </p>
                )}
            </CardContent>
        </Card>
    );
}
